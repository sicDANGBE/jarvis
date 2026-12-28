import type { LocalizedText } from "./packages";

/** A secret a catalogue server needs, asked once and kept in the vault (issue #34). */
export interface McpCatalogSecret {
  /** The vault name, used as `{{secret:name}}` in the server's headers or env. */
  readonly name: string;
  readonly label: LocalizedText;
}

/** A catalogue server as the Packages page shows it: no header or env value. */
export interface McpCatalogView {
  readonly id: string;
  readonly label: LocalizedText;
  readonly description?: LocalizedText;
  readonly transport: "http" | "stdio";
  readonly secrets: readonly (McpCatalogSecret & { readonly stored: boolean })[];
  readonly installed: boolean;
}
