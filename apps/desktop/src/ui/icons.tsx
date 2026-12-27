import type { ReactNode } from "react";

function Icon({ children }: { readonly children: ReactNode }) {
  return (
    <svg aria-hidden="true" fill="none" viewBox="0 0 20 20">
      {children}
    </svg>
  );
}

export function PlusIcon() {
  return (
    <Icon>
      <path
        d="M10 4.25v11.5M4.25 10h11.5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.7"
      />
    </Icon>
  );
}

export function TerminalIcon() {
  return (
    <Icon>
      <rect
        x="3.3"
        y="4.1"
        width="13.4"
        height="11.8"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <path
        d="m6.2 7.4 2.2 2.1-2.2 2.1M9.7 12h3.7"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.35"
      />
    </Icon>
  );
}

export function BrowserPreviewIcon() {
  return (
    <Icon>
      <rect
        x="3.1"
        y="4.1"
        width="13.8"
        height="11.8"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <path d="M3.4 7.4h13.2" stroke="currentColor" strokeLinecap="round" strokeWidth="1.35" />
      <path
        d="M6 5.75h.02M8.15 5.75h.02"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.7"
      />
      <path
        d="m8.1 10.1 1.8 1.8 3.5-3.6"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.45"
      />
    </Icon>
  );
}

export function SidebarToggleIcon() {
  return (
    <Icon>
      <rect
        x="3.4"
        y="4.1"
        width="13.2"
        height="11.8"
        rx="2.2"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <path d="M7.4 4.2v11.6" stroke="currentColor" strokeWidth="1.35" />
      <path
        d="M11 8.1 8.9 10l2.1 1.9"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.35"
      />
    </Icon>
  );
}

export function SidePanelIcon() {
  return (
    <Icon>
      <rect
        x="3.2"
        y="3.6"
        width="13.6"
        height="12.8"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <path d="M12.2 3.6v12.8" stroke="currentColor" strokeWidth="1.35" />
    </Icon>
  );
}

export function MaximizeIcon() {
  return (
    <Icon>
      <path
        d="M6.1 3.8H3.8v2.3M13.9 3.8h2.3v2.3M6.1 16.2H3.8v-2.3M13.9 16.2h2.3v-2.3"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.45"
      />
      <path d="M7 7h6v6H7z" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.25" />
    </Icon>
  );
}

export function MinimizeIcon() {
  return (
    <Icon>
      <path
        d="M3.9 7.1h3.2V3.9M16.1 7.1h-3.2V3.9M3.9 12.9h3.2v3.2M16.1 12.9h-3.2v3.2"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.45"
      />
      <path
        d="M7.7 7.7h4.6v4.6H7.7z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.2"
      />
    </Icon>
  );
}

export function CloseIcon() {
  return (
    <Icon>
      <path d="m6 6 8 8M14 6l-8 8" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
    </Icon>
  );
}

export function ArrowUpIcon() {
  return (
    <Icon>
      <path d="M10 15.2V4.8" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
      <path
        d="M5.8 9 10 4.8 14.2 9"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </Icon>
  );
}

/** Jarvis's mark; the same drawing as `resources/icon.svg`, the app icon. */
export function JarvisLogoMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 1024 1024" fill="none">
      <defs>
        <linearGradient id="jarvis-logo-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1e1b4b" />
          <stop offset="1" stopColor="#4338ca" />
        </linearGradient>
      </defs>
      <rect width="1024" height="1024" rx="232" fill="url(#jarvis-logo-bg)" />
      <path
        d="M 628 262 V 598 A 176 176 0 0 1 276 598"
        stroke="#ffffff"
        strokeWidth="124"
        strokeLinecap="round"
      />
      <path
        d="M 344 220 Q 352 300 432 308 Q 352 316 344 396 Q 336 316 256 308 Q 336 300 344 220 Z"
        fill="#a5f3fc"
      />
    </svg>
  );
}

export function SpeakerIcon() {
  return (
    <Icon>
      <path
        d="M3.4 7.6h2.7L9.8 4.4v11.2l-3.7-3.2H3.4z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
      <path
        d="M12.6 7.4a3.4 3.4 0 0 1 0 5.2M14.6 5.2a6.4 6.4 0 0 1 0 9.6"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.6"
      />
    </Icon>
  );
}

/** A scanned page under a reading frame: text recognition (issue #45). */
export function ScanTextIcon() {
  return (
    <Icon>
      <path
        d="M3.6 6.6V4.9c0-.7.6-1.3 1.3-1.3h1.7M13.4 3.6h1.7c.7 0 1.3.6 1.3 1.3v1.7M16.4 13.4v1.7c0 .7-.6 1.3-1.3 1.3h-1.7M6.6 16.4H4.9c-.7 0-1.3-.6-1.3-1.3v-1.7"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.5"
      />
      <path
        d="M6.8 7.6h6.4M6.8 10h6.4M6.8 12.4h4"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.5"
      />
    </Icon>
  );
}

export function MicIcon() {
  return (
    <Icon>
      <rect
        x="7.4"
        y="2.9"
        width="5.2"
        height="9"
        rx="2.6"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="M4.9 9.6a5.1 5.1 0 0 0 10.2 0M10 14.7v2.4"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.6"
      />
    </Icon>
  );
}

export function StopSquareIcon() {
  return (
    <Icon>
      <rect x="5.2" y="5.2" width="9.6" height="9.6" rx="1.6" fill="currentColor" />
    </Icon>
  );
}

export function FolderIcon() {
  return (
    <Icon>
      <path
        d="M2.75 6.5a1.75 1.75 0 0 1 1.75-1.75h3.1l1.5 1.7h6.4a1.75 1.75 0 0 1 1.75 1.75v5.3a1.75 1.75 0 0 1-1.75 1.75H4.5a1.75 1.75 0 0 1-1.75-1.75V6.5Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.5"
      />
    </Icon>
  );
}

export function FileIcon() {
  return (
    <Icon>
      <path
        d="M6.1 3.9h5.6l2.3 2.3v8a1.7 1.7 0 0 1-1.7 1.7H6.1a1.7 1.7 0 0 1-1.7-1.7V5.6a1.7 1.7 0 0 1 1.7-1.7Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.35"
      />
      <path
        d="M11.7 3.9v2.4h2.3M7.2 9.15h5.6M7.2 11.8h4.2"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.35"
      />
    </Icon>
  );
}

/** A document with a table: the office suite (issue #81). */
export function MailIcon() {
  return (
    <Icon>
      <rect
        x="3.4"
        y="5"
        width="13.2"
        height="10"
        rx="1.7"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <path d="m3.8 6 6.2 4.8L16.2 6" stroke="currentColor" strokeWidth="1.35" />
    </Icon>
  );
}

export function OfficeDocumentIcon() {
  return (
    <Icon>
      <rect
        x="4.2"
        y="3.6"
        width="11.6"
        height="12.8"
        rx="1.7"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <path d="M4.2 8.2h11.6M4.2 12h11.6M9 8.2v8.2" stroke="currentColor" strokeWidth="1.35" />
    </Icon>
  );
}

export function DiagramIcon() {
  return (
    <Icon>
      <rect
        x="3.4"
        y="3.6"
        width="5.2"
        height="4"
        rx="1"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <rect
        x="11.4"
        y="12.4"
        width="5.2"
        height="4"
        rx="1"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <path
        d="M6 7.6v3.2a1.6 1.6 0 0 0 1.6 1.6h3.8"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.35"
      />
    </Icon>
  );
}

export function ArchiveIcon() {
  return (
    <Icon>
      <path
        d="M4.1 5.1h11.8l-.8 10.1a1.2 1.2 0 0 1-1.2 1.1H6.1a1.2 1.2 0 0 1-1.2-1.1L4.1 5.1Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.35"
      />
      <path
        d="M3.4 4.1h13.2v2.4H3.4zM7.1 9.15h5.8"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.35"
      />
    </Icon>
  );
}

export function RestoreIcon() {
  return (
    <Icon>
      <path
        d="M4.1 6.15h11.8l-.8 9.05a1.2 1.2 0 0 1-1.2 1.1H6.1a1.2 1.2 0 0 1-1.2-1.1L4.1 6.15Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.35"
      />
      <path d="M3.4 5.15h13.2v2.1H3.4z" stroke="currentColor" strokeWidth="1.35" />
      <path
        d="M10 12.8V8.4m0 0L8.2 10.2M10 8.4l1.8 1.8"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.35"
      />
    </Icon>
  );
}

export function ChevronDownIcon() {
  return (
    <Icon>
      <path
        d="m5.7 8.1 4.3 4.1 4.3-4.1"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.5"
      />
    </Icon>
  );
}

export function ChevronRightIcon() {
  return (
    <Icon>
      <path
        d="m8.1 5.7 4.1 4.3-4.1 4.3"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.5"
      />
    </Icon>
  );
}

export function CheckIcon() {
  return (
    <Icon>
      <path
        d="m5.2 10.4 3.1 3.1 6.5-6.8"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
    </Icon>
  );
}

export function CustomizeSidebarIcon() {
  return (
    <Icon>
      <path
        d="M3.2 5.2h4.4M10.6 5.2h6.2M3.2 10h7.2M13.6 10h3.2M3.2 14.8h2.2M8.6 14.8h8.2"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.5"
      />
      <path
        d="M8.8 3.6v3.2M12.4 8.4v3.2M6.6 13.2v3.2"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.5"
      />
    </Icon>
  );
}

export function PencilIcon() {
  return (
    <Icon>
      <path
        d="M12.8 4.2a1.6 1.6 0 0 1 2.3 2.3L7.6 14l-3.1.8.8-3.1 7.5-7.5Z"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
        fill="none"
      />
    </Icon>
  );
}

export function CopyIcon() {
  return (
    <Icon>
      <rect
        x="6.5"
        y="6.5"
        width="9"
        height="9"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
      />
      <path
        d="M4.5 13.5V5a1.5 1.5 0 0 1 1.5-1.5h8.5"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
        strokeLinecap="round"
      />
    </Icon>
  );
}

export function SparkIcon() {
  return (
    <Icon>
      <path
        d="m10 3.1 1.55 3.66 3.66 1.55-3.66 1.55L10 13.5l-1.55-3.64L4.8 8.3l3.65-1.55L10 3.1Zm5 8.6.72 1.58 1.58.72-1.58.72L15 16.3l-.72-1.58-1.58-.72 1.58-.72.72-1.58Z"
        fill="currentColor"
      />
    </Icon>
  );
}

export function PiGlyphIcon() {
  return (
    <Icon>
      <path d="M5 5.25h10" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" />
      <path d="M8 5.25v9.5" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" />
      <path
        d="M8 10.5c0-1.55 1.15-2.8 2.6-2.8 1.05 0 1.95.5 2.45 1.45"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.5"
      />
    </Icon>
  );
}
export function SettingsIcon() {
  return (
    <Icon>
      <path
        d="M8.8 3.6h2.4l.4 1.6 1.5.62 1.42-.85 1.7 1.7-.86 1.43.63 1.5 1.6.4v2.4l-1.6.4-.63 1.5.86 1.43-1.7 1.7-1.42-.85-1.5.62-.4 1.6H8.8l-.4-1.6-1.5-.62-1.42.85-1.7-1.7.86-1.43-.63-1.5-1.6-.4v-2.4l1.6-.4.63-1.5-.86-1.43 1.7-1.7 1.42.85 1.5-.62.4-1.6Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.25"
      />
      <circle cx="10" cy="10" r="2.3" stroke="currentColor" strokeWidth="1.25" />
    </Icon>
  );
}

export function ModelIcon() {
  return (
    <Icon>
      <path
        d="M10 3.3 15.8 6.4v7.2L10 16.7 4.2 13.6V6.4L10 3.3Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.4"
      />
      <path d="M4.5 6.65 10 9.7l5.5-3.05M10 9.8v6.5" stroke="currentColor" strokeWidth="1.2" />
    </Icon>
  );
}

export function ReasoningIcon() {
  return (
    <Icon>
      <path
        d="M7.2 6.1a2.6 2.6 0 1 1 2.6 2.6v1.05M12.35 6.35a2.2 2.2 0 1 1-2.2-2.2"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.35"
      />
      <path
        d="M7.2 13.6h5.6M8.2 16h3.6"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.35"
      />
    </Icon>
  );
}

export function StatusIcon() {
  return (
    <Icon>
      <path d="M4.3 10h11.4" stroke="currentColor" strokeLinecap="round" strokeWidth="1.4" />
      <path d="M10 4.3v11.4" stroke="currentColor" strokeLinecap="round" strokeWidth="1.4" />
      <circle cx="10" cy="10" r="6.6" stroke="currentColor" strokeWidth="1.3" />
    </Icon>
  );
}

export function SkillIcon() {
  return (
    <Icon>
      <path
        d="M10 2.8 15.8 6v8L10 17.2 4.2 14V6L10 2.8Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.35"
      />
      <path d="M10 2.8V17.2M4.2 6 10 9.2 15.8 6" stroke="currentColor" strokeWidth="1.2" />
    </Icon>
  );
}

export function ExtensionIcon() {
  return (
    <Icon>
      <path
        d="M8.2 3.5 6.7 5a2.3 2.3 0 1 0 1.8 1.8L10 5.3l1.5 1.5a2.3 2.3 0 1 0 1.8-1.8l-1.5-1.5H8.2Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.3"
      />
      <path d="M10 9.1v7.1" stroke="currentColor" strokeLinecap="round" strokeWidth="1.3" />
    </Icon>
  );
}

/** A filled dot: a thread marked unread (issue #86). */
export function DotIcon() {
  return (
    <Icon>
      <circle cx="10" cy="10" r="3.4" fill="currentColor" />
    </Icon>
  );
}

/** A window with an arrow out of it: open a thread in its own window (issue #86). */
export function NewWindowIcon() {
  return (
    <Icon>
      <path
        d="M9 4.5H5.5a1.5 1.5 0 0 0-1.5 1.5v8.5a1.5 1.5 0 0 0 1.5 1.5H14a1.5 1.5 0 0 0 1.5-1.5V11"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.35"
      />
      <path
        d="M11.5 3.8h4.7v4.7M16 4l-6 6"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.35"
      />
    </Icon>
  );
}

/** An open eye: show a hidden thread again (issue #86). */
export function EyeIcon() {
  return (
    <Icon>
      <path
        d="M2.9 10s2.6-4.8 7.1-4.8 7.1 4.8 7.1 4.8-2.6 4.8-7.1 4.8S2.9 10 2.9 10Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.35"
      />
      <circle cx="10" cy="10" r="2.1" stroke="currentColor" strokeWidth="1.35" />
    </Icon>
  );
}

/** A struck eye: hide a thread for a while (issue #86). */
export function EyeOffIcon() {
  return (
    <Icon>
      <path
        d="M2.9 10s2.6-4.8 7.1-4.8 7.1 4.8 7.1 4.8-2.6 4.8-7.1 4.8S2.9 10 2.9 10Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.35"
      />
      <path d="M4 16 16 4" stroke="currentColor" strokeLinecap="round" strokeWidth="1.35" />
    </Icon>
  );
}

export function ClockIcon() {
  return (
    <Icon>
      <circle cx="10" cy="10" r="6.6" stroke="currentColor" strokeWidth="1.35" />
      <path
        d="M10 6.4V10l2.4 1.6"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.35"
      />
    </Icon>
  );
}

export function RefreshIcon() {
  return (
    <Icon>
      <path
        d="M15.1 8.2A5.6 5.6 0 1 0 15 12.8M15.2 4.9v3.7h-3.7"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.45"
      />
    </Icon>
  );
}

export function PinIcon({ filled = false }: { readonly filled?: boolean }) {
  return (
    <Icon>
      <path
        d="M7.2 3.8h5.6l-.8 4 2.2 2.2v1.4H5.8V10l2.2-2.2-.8-4Z"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.35"
      />
      <path d="M10 11.4v4.8" stroke="currentColor" strokeLinecap="round" strokeWidth="1.35" />
    </Icon>
  );
}

export function WorktreeIcon() {
  return (
    <Icon>
      <path
        d="M6 5.3h8.1v8.1"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.45"
      />
      <path
        d="M13.9 5.45 5.9 13.45"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.45"
      />
      <path
        d="M5.85 9.75v3.95h3.95"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.45"
      />
    </Icon>
  );
}

export function ForkIcon() {
  return (
    <Icon>
      <circle cx="6" cy="5" r="1.85" stroke="currentColor" strokeWidth="1.45" />
      <circle cx="6" cy="15" r="1.85" stroke="currentColor" strokeWidth="1.45" />
      <circle cx="14" cy="5" r="1.85" stroke="currentColor" strokeWidth="1.45" />
      <path d="M6 6.85v6.3" stroke="currentColor" strokeLinecap="round" strokeWidth="1.45" />
      <path
        d="M14 6.85v1.4c0 2.1-1.6 3.4-3.6 3.7L7.8 11.7"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.45"
      />
    </Icon>
  );
}

export function GripIcon() {
  return (
    <Icon>
      <circle cx="8" cy="7" r="1.2" fill="currentColor" />
      <circle cx="12" cy="7" r="1.2" fill="currentColor" />
      <circle cx="8" cy="10" r="1.2" fill="currentColor" />
      <circle cx="12" cy="10" r="1.2" fill="currentColor" />
      <circle cx="8" cy="13" r="1.2" fill="currentColor" />
      <circle cx="12" cy="13" r="1.2" fill="currentColor" />
    </Icon>
  );
}

export function DiffIcon() {
  return (
    <Icon>
      <path
        d="M7 7h6M7 10h4M7 13h5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.3"
      />
      <rect
        x="4"
        y="4"
        width="12"
        height="12"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.3"
        fill="none"
      />
    </Icon>
  );
}

export function FileDiffIcon() {
  return (
    <Icon>
      <rect x="4" y="3.5" width="12" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M10 6.5v4M8 8.5h4M8 13.5h4"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.3"
      />
    </Icon>
  );
}

export function ChatIcon() {
  return (
    <Icon>
      <path
        d="M4.2 5.6a1.9 1.9 0 0 1 1.9-1.9h7.8a1.9 1.9 0 0 1 1.9 1.9v5.2a1.9 1.9 0 0 1-1.9 1.9H9.1l-3.2 2.7v-2.7h.2a1.9 1.9 0 0 1-1.9-1.9V5.6Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.4"
      />
    </Icon>
  );
}

export function SearchIcon() {
  return (
    <Icon>
      <circle cx="8.75" cy="8.75" r="4.9" stroke="currentColor" strokeWidth="1.6" />
      <path d="m12.4 12.4 3.6 3.6" stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" />
    </Icon>
  );
}

export function GlobeIcon() {
  return (
    <Icon>
      <g stroke="currentColor" strokeWidth="1.35">
        <circle cx="10" cy="10" r="6.4" />
        <path d="M3.6 10h12.8M10 3.6c2.4 2 2.4 10.8 0 12.8M10 3.6c-2.4 2-2.4 10.8 0 12.8" />
      </g>
    </Icon>
  );
}

export function PackageIcon() {
  return (
    <Icon>
      <path
        d="M10 3 16 6.2v7.6L10 17l-6-3.2V6.2L10 3ZM4.2 6.4 10 9.5l5.8-3.1M10 9.5V17M7 4.7l5.9 3.1"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.35"
      />
    </Icon>
  );
}

export function SunIcon() {
  return (
    <Icon>
      <circle cx="10" cy="10" r="3" stroke="currentColor" strokeWidth="1.35" />
      <path
        d="M10 3.2v1.4M10 15.4v1.4M3.2 10h1.4M15.4 10h1.4M5.2 5.2l1 1M13.8 13.8l1 1M5.2 14.8l1-1M13.8 6.2l1-1"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.35"
      />
    </Icon>
  );
}

export function BellIcon() {
  return (
    <Icon>
      <path
        d="M5.6 13.6V9.2a4.4 4.4 0 0 1 8.8 0v4.4l1.1 1.4H4.5l1.1-1.4Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.35"
      />
      <path
        d="M8.4 16.6a1.7 1.7 0 0 0 3.2 0"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.35"
      />
    </Icon>
  );
}

export function KeyboardIcon() {
  return (
    <Icon>
      <rect
        x="3.2"
        y="5.4"
        width="13.6"
        height="9.2"
        rx="1.8"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <path
        d="M6.2 8.4h.1M8.7 8.4h.1M11.2 8.4h.1M13.7 8.4h.1M7.4 11.6h5.2"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.5"
      />
    </Icon>
  );
}

export function SlidersIcon() {
  return (
    <Icon>
      <path
        d="M4 6h7M14 6h2M4 10h2M9 10h7M4 14h9M16 14h0"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.35"
      />
      <circle cx="12.5" cy="6" r="1.5" stroke="currentColor" strokeWidth="1.35" />
      <circle cx="7.5" cy="10" r="1.5" stroke="currentColor" strokeWidth="1.35" />
      <circle cx="14.5" cy="14" r="1.5" stroke="currentColor" strokeWidth="1.35" />
    </Icon>
  );
}

export function LockIcon() {
  return (
    <Icon>
      <rect
        x="4.6"
        y="8.6"
        width="10.8"
        height="7.6"
        rx="1.8"
        stroke="currentColor"
        strokeWidth="1.35"
      />
      <path
        d="M7 8.6V6.6a3 3 0 0 1 6 0v2M10 11.6v1.6"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.35"
      />
    </Icon>
  );
}

export function PlugIcon() {
  return (
    <Icon>
      <path
        d="M7.4 3.6v3M12.6 3.6v3M5.6 6.6h8.8v2.6a4.4 4.4 0 0 1-8.8 0V6.6ZM10 13.6v2.8"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.35"
      />
    </Icon>
  );
}

export function MoreIcon() {
  return (
    <Icon>
      <circle cx="5" cy="10" r="1.25" fill="currentColor" />
      <circle cx="10" cy="10" r="1.25" fill="currentColor" />
      <circle cx="15" cy="10" r="1.25" fill="currentColor" />
    </Icon>
  );
}

export function MinusIcon() {
  return (
    <Icon>
      <path d="M4.25 10h11.5" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" />
    </Icon>
  );
}
