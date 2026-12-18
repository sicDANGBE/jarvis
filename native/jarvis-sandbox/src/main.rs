//! jarvis-sandbox — runs one command in Jarvis's sandbox (issue #55), without any privilege.
//!
//! Layer 1, always: Landlock limits files (read-only, read-write, everything else absent) and,
//! from ABI 4, TCP connections to the proxy's port only; seccomp refuses UDP, raw, packet and
//! netlink sockets (no direct DNS; netlink route and sock_diag stay readable for `ip` and `ss`),
//! ptrace, mount, keyctl, bpf and new namespaces. Without Landlock's
//! network ABI, every AF_INET/AF_INET6 socket is refused: the command has no network.
//! Variables whose name suggests a secret are not passed on.
//!
//! Usage:
//!   jarvis-sandbox --probe
//!   jarvis-sandbox --policy <base64 JSON> -- <command> [args...]
//!
//! Exit code 125: the sandbox could not be applied in `required` mode (the command did not run).

use std::collections::BTreeMap;
use std::ffi::CString;
use std::path::Path;

use base64::Engine;
use landlock::{
    Access, AccessFs, AccessNet, CompatLevel, Compatible, NetPort, PathBeneath, PathFd, Ruleset,
    RulesetAttr, RulesetCreatedAttr, RulesetStatus, ABI,
};
use seccompiler::{
    BpfProgram, SeccompAction, SeccompCmpArgLen, SeccompCmpOp, SeccompCondition, SeccompFilter,
    SeccompRule,
};
use serde::Deserialize;

/// The highest Landlock ABI this launcher knows; the kernel may offer less.
const LANDLOCK_ABI: ABI = ABI::V5;
const EXIT_NOT_APPLIED: i32 = 125;

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Policy {
    /// "required" (default): refuse to run without Landlock. "preferred": warn and run.
    #[serde(default)]
    pub mode: Option<String>,
    /// Read and execute.
    #[serde(default)]
    pub read: Vec<String>,
    /// Read, write, create, delete.
    #[serde(default)]
    pub write: Vec<String>,
    /// Listing only: names are visible, contents are not (the home folder, issue #79).
    #[serde(default)]
    pub list: Vec<String>,
    /// The only TCP port the command may connect to (Jarvis's proxy). None: no network.
    #[serde(default)]
    pub proxy_port: Option<u16>,
    /// Variables to set (HTTPS_PROXY…).
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    /// Variables kept even if their name suggests a secret: those an MCP server's own
    /// configuration declares (their values come from the vault).
    #[serde(default)]
    pub keep_env: Vec<String>,
}

/// Names that suggest a secret: never passed to the command (secrets go through the vault).
pub fn is_secret_name(name: &str) -> bool {
    let upper = name.to_ascii_uppercase();
    [
        "KEY", "TOKEN", "SECRET", "PASSWORD", "PASSWD", "CREDENTIAL", "AUTH", "COOKIE", "SESSION",
        "PRIVATE",
    ]
    .iter()
    .any(|word| upper.contains(word))
}

/// The environment the command gets: the current one without secrets, plus the policy's.
pub fn sandbox_env(
    current: impl Iterator<Item = (String, String)>,
    extra: &BTreeMap<String, String>,
    keep: &[String],
) -> BTreeMap<String, String> {
    let mut env: BTreeMap<String, String> = current
        .filter(|(name, _)| !is_secret_name(name) || keep.iter().any(|kept| kept == name))
        .collect();
    for (name, value) in extra {
        env.insert(name.clone(), value.clone());
    }
    env
}

/// The kernel's Landlock ABI version, or 0 when Landlock is unavailable.
pub fn kernel_landlock_abi() -> i64 {
    // landlock_create_ruleset(NULL, 0, LANDLOCK_CREATE_RULESET_VERSION)
    let version = unsafe {
        libc::syscall(
            libc::SYS_landlock_create_ruleset,
            std::ptr::null::<libc::c_void>(),
            0usize,
            1u32,
        )
    };
    if version < 0 {
        0
    } else {
        version
    }
}

fn apply_landlock(policy: &Policy, network: bool) -> Result<RulesetStatus, String> {
    let abi = LANDLOCK_ABI;
    let mut ruleset = Ruleset::default()
        .set_compatibility(CompatLevel::BestEffort)
        .handle_access(AccessFs::from_all(abi))
        .map_err(|error| error.to_string())?;
    if network {
        ruleset = ruleset
            .handle_access(AccessNet::ConnectTcp | AccessNet::BindTcp)
            .map_err(|error| error.to_string())?;
    }
    let mut created = ruleset.create().map_err(|error| error.to_string())?;
    let list_only = AccessFs::from_all(abi) & AccessFs::ReadDir;
    let rules = policy
        .list
        .iter()
        .map(|path| (path, list_only))
        .chain(policy.read.iter().map(|path| (path, AccessFs::from_read(abi))))
        .chain(policy.write.iter().map(|path| (path, AccessFs::from_all(abi))));
    for (path, access) in rules {
        let target = Path::new(path);
        if !target.exists() {
            continue;
        }
        // A file only takes the rights that apply to files.
        let access = if target.is_dir() {
            access
        } else {
            access & AccessFs::from_file(abi)
        };
        let fd = PathFd::new(target).map_err(|error| format!("{path}: {error}"))?;
        created = created
            .add_rule(PathBeneath::new(fd, access))
            .map_err(|error| format!("{path}: {error}"))?;
    }
    if network {
        if let Some(port) = policy.proxy_port {
            created = created
                .add_rule(NetPort::new(port, AccessNet::ConnectTcp))
                .map_err(|error| error.to_string())?;
        }
    }
    let status = created.restrict_self().map_err(|error| error.to_string())?;
    Ok(status.ruleset)
}

fn masked(index: u8, mask: u64, value: u64) -> SeccompCondition {
    SeccompCondition::new(
        index,
        SeccompCmpArgLen::Dword,
        SeccompCmpOp::MaskedEq(mask),
        value,
    )
    .expect("valid seccomp condition")
}

fn not_equals(index: u8, value: u64) -> SeccompCondition {
    SeccompCondition::new(index, SeccompCmpArgLen::Dword, SeccompCmpOp::Ne, value)
        .expect("valid seccomp condition")
}

fn equals(index: u8, value: u64) -> SeccompCondition {
    SeccompCondition::new(index, SeccompCmpArgLen::Dword, SeccompCmpOp::Eq, value)
        .expect("valid seccomp condition")
}

/// The seccomp filter: refused calls fail with EPERM; everything else is allowed.
pub fn seccomp_program(tcp_allowed: bool) -> Result<BpfProgram, String> {
    let inet = [libc::AF_INET as u64, libc::AF_INET6 as u64];
    let mut socket_rules = Vec::new();
    for domain in inet {
        if tcp_allowed {
            // Only stream sockets: no UDP (direct DNS), no raw sockets.
            for kind in [libc::SOCK_DGRAM as u64, libc::SOCK_RAW as u64] {
                socket_rules.push(
                    SeccompRule::new(vec![equals(0, domain), masked(1, 0xf, kind)])
                        .map_err(|error| error.to_string())?,
                );
            }
        } else {
            socket_rules
                .push(SeccompRule::new(vec![equals(0, domain)]).map_err(|error| error.to_string())?);
        }
    }
    // Netlink is read for `ip` and `ss` (NETLINK_ROUTE, NETLINK_SOCK_DIAG; changing anything
    // there needs root, which Jarvis never is); every other netlink family is refused (#79).
    socket_rules.push(
        SeccompRule::new(vec![
            equals(0, libc::AF_NETLINK as u64),
            not_equals(2, libc::NETLINK_ROUTE as u64),
            not_equals(2, libc::NETLINK_SOCK_DIAG as u64),
        ])
        .map_err(|error| error.to_string())?,
    );
    socket_rules.push(
        SeccompRule::new(vec![equals(0, libc::AF_PACKET as u64)])
            .map_err(|error| error.to_string())?,
    );

    let clone_rules = [
        libc::CLONE_NEWUSER,
        libc::CLONE_NEWNS,
        libc::CLONE_NEWNET,
        libc::CLONE_NEWPID,
        libc::CLONE_NEWIPC,
        libc::CLONE_NEWUTS,
        libc::CLONE_NEWCGROUP,
    ]
    .iter()
    .map(|flag| SeccompRule::new(vec![masked(0, *flag as u64, *flag as u64)]))
    .collect::<Result<Vec<_>, _>>()
    .map_err(|error| error.to_string())?;

    let mut rules: BTreeMap<i64, Vec<SeccompRule>> = BTreeMap::new();
    rules.insert(libc::SYS_socket, socket_rules);
    rules.insert(libc::SYS_clone, clone_rules);
    for always in [
        libc::SYS_ptrace,
        libc::SYS_mount,
        libc::SYS_umount2,
        libc::SYS_pivot_root,
        libc::SYS_keyctl,
        libc::SYS_add_key,
        libc::SYS_request_key,
        libc::SYS_bpf,
        libc::SYS_unshare,
        libc::SYS_setns,
        libc::SYS_process_vm_readv,
        libc::SYS_process_vm_writev,
    ] {
        rules.insert(always, vec![]);
    }
    let arch = std::env::consts::ARCH
        .try_into()
        .map_err(|_| "unsupported architecture".to_string())?;
    let filter = SeccompFilter::new(
        rules,
        SeccompAction::Allow,
        SeccompAction::Errno(libc::EPERM as u32),
        arch,
    )
    .map_err(|error| error.to_string())?;
    filter.try_into().map_err(|error: seccompiler::BackendError| error.to_string())
}

/**
 * clone3 hides its flags in memory, out of seccomp's reach: answering ENOSYS (not EPERM) makes
 * libc fall back to clone, whose flags the main filter checks. Threads keep working.
 */
pub fn clone3_program() -> Result<BpfProgram, String> {
    let mut rules: BTreeMap<i64, Vec<SeccompRule>> = BTreeMap::new();
    rules.insert(libc::SYS_clone3, vec![]);
    let arch = std::env::consts::ARCH
        .try_into()
        .map_err(|_| "unsupported architecture".to_string())?;
    let filter = SeccompFilter::new(
        rules,
        SeccompAction::Allow,
        SeccompAction::Errno(libc::ENOSYS as u32),
        arch,
    )
    .map_err(|error| error.to_string())?;
    filter.try_into().map_err(|error: seccompiler::BackendError| error.to_string())
}

fn fail(message: &str) -> ! {
    eprintln!("jarvis-sandbox: {message}");
    std::process::exit(EXIT_NOT_APPLIED);
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("--probe") {
        let abi = kernel_landlock_abi();
        println!("{{\"landlock\":{abi},\"network\":{}}}", abi >= 4);
        return;
    }
    if args.get(1).map(String::as_str) != Some("--policy") || args.get(3).map(String::as_str) != Some("--") {
        fail("usage: jarvis-sandbox --policy <base64 JSON> -- <command> [args...]");
    }
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(&args[2])
        .unwrap_or_else(|_| fail("invalid policy encoding"));
    let policy: Policy =
        serde_json::from_slice(&decoded).unwrap_or_else(|error| fail(&format!("invalid policy: {error}")));
    let command = &args[4..];
    if command.is_empty() {
        fail("no command");
    }
    let required = policy.mode.as_deref() != Some("preferred");
    let abi = kernel_landlock_abi();
    let network = abi >= 4;

    match apply_landlock(&policy, network) {
        Ok(RulesetStatus::FullyEnforced) | Ok(RulesetStatus::PartiallyEnforced) => {}
        Ok(RulesetStatus::NotEnforced) | Err(_) if required => {
            fail("Landlock is not available on this computer: the command was refused (sandbox required)")
        }
        Ok(RulesetStatus::NotEnforced) | Err(_) => {
            eprintln!("jarvis-sandbox: warning: Landlock is not available, the command runs without file isolation");
        }
    }
    if !network {
        eprintln!("jarvis-sandbox: this kernel cannot filter network ports: the command has no network");
    }
    let program = seccomp_program(network).unwrap_or_else(|error| fail(&format!("seccomp: {error}")));
    let clone3 = clone3_program().unwrap_or_else(|error| fail(&format!("seccomp: {error}")));
    if let Err(error) =
        seccompiler::apply_filter(&clone3).and_then(|()| seccompiler::apply_filter(&program))
    {
        if required {
            fail(&format!("seccomp could not be applied: {error}"));
        }
        eprintln!("jarvis-sandbox: warning: seccomp could not be applied: {error}");
    }

    let env = sandbox_env(std::env::vars(), &policy.env, &policy.keep_env);
    let c_program = CString::new(command[0].as_str()).unwrap_or_else(|_| fail("invalid command"));
    let c_args: Vec<CString> = command
        .iter()
        .map(|arg| CString::new(arg.as_str()).unwrap_or_else(|_| fail("invalid argument")))
        .collect();
    let c_env: Vec<CString> = env
        .iter()
        .filter_map(|(name, value)| CString::new(format!("{name}={value}")).ok())
        .collect();
    let mut argv: Vec<*const libc::c_char> = c_args.iter().map(|arg| arg.as_ptr()).collect();
    argv.push(std::ptr::null());
    let mut envp: Vec<*const libc::c_char> = c_env.iter().map(|entry| entry.as_ptr()).collect();
    envp.push(std::ptr::null());
    // PATH lookup with the sandbox's environment.
    for (name, value) in &env {
        std::env::set_var(name, value);
    }
    unsafe {
        libc::execvpe(c_program.as_ptr(), argv.as_ptr(), envp.as_ptr());
    }
    eprintln!(
        "jarvis-sandbox: cannot run {}: {}",
        command[0],
        std::io::Error::last_os_error()
    );
    std::process::exit(127);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secret_names_are_not_passed_on() {
        let current = vec![
            ("PATH".to_string(), "/usr/bin".to_string()),
            ("GITHUB_TOKEN".to_string(), "x".to_string()),
            ("OPENAI_API_KEY".to_string(), "x".to_string()),
            ("SSH_AUTH_SOCK".to_string(), "/run/x".to_string()),
            ("DB_PASSWORD".to_string(), "x".to_string()),
            ("LANG".to_string(), "fr_FR.UTF-8".to_string()),
        ];
        let mut extra = BTreeMap::new();
        extra.insert("HTTPS_PROXY".to_string(), "http://127.0.0.1:4242".to_string());
        let env = sandbox_env(current.clone().into_iter(), &extra, &[]);
        assert_eq!(
            env.keys().cloned().collect::<Vec<_>>(),
            vec!["HTTPS_PROXY", "LANG", "PATH"]
        );
        let kept = sandbox_env(current.into_iter(), &extra, &["OPENAI_API_KEY".to_string()]);
        assert!(kept.contains_key("OPENAI_API_KEY"));
        assert!(!kept.contains_key("GITHUB_TOKEN"));
    }

    #[test]
    fn policy_parses_with_defaults() {
        let policy: Policy =
            serde_json::from_str(r#"{"read":["/usr"],"write":["/tmp"],"proxyPort":4242}"#).unwrap();
        assert_eq!(policy.proxy_port, Some(4242));
        assert!(policy.list.is_empty());
        assert!(policy.mode.is_none());
        assert!(policy.env.is_empty());
    }

    #[test]
    fn seccomp_program_builds() {
        assert!(seccomp_program(true).is_ok());
        assert!(seccomp_program(false).is_ok());
        assert!(clone3_program().is_ok());
    }
}
