/**
 * Une vue native (`WebContentsView`) dessinée au-dessus d'un onglet du panneau latéral : le
 * navigateur intégré (#28) et l'éditeur draw.io (#29). Le panneau donne le rectangle de sa zone ;
 * la vue s'y place dès qu'elle existe, et disparaît quand le panneau se ferme.
 */
import type { BrowserWindow, WebContentsView } from "electron";

import type { BrowserBounds } from "../../contracts/browser";

export class NativeViewPlacement {
  private view: WebContentsView | undefined;
  private host: BrowserWindow | undefined;
  private placement: { readonly window: BrowserWindow; readonly bounds: BrowserBounds } | undefined;

  /** The panel's rectangle in `window`, or null when the panel is hidden. */
  setBounds(window: BrowserWindow, bounds: BrowserBounds | null): void {
    this.placement = bounds ? { window, bounds } : undefined;
    this.place();
  }

  /** The view to place, once created (or undefined once destroyed). */
  attach(view: WebContentsView | undefined): void {
    if (this.view && this.view !== view) this.detach();
    this.view = view;
    this.place();
  }

  private detach(): void {
    if (this.view && this.host && !this.host.isDestroyed()) {
      this.host.contentView.removeChildView(this.view);
    }
    this.host = undefined;
  }

  private place(): void {
    const view = this.view;
    if (!view) return;
    const target = this.placement;
    if (!target || target.window.isDestroyed()) {
      this.detach();
      return;
    }
    if (this.host !== target.window) {
      this.detach();
      target.window.contentView.addChildView(view);
      this.host = target.window;
    }
    const { bounds } = target;
    view.setBounds({
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.max(0, Math.round(bounds.width)),
      height: Math.max(0, Math.round(bounds.height)),
    });
  }
}
