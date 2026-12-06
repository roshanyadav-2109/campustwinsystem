"use client";
// A fee form in an Astryx dialog (accessible modal behaviour), with our own content inside.
// `purpose="form"`: a stray click outside does not lose what was typed; Escape still closes.
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";

export function FeeDialog({ title, subtitle, onClose, width = 560, children }: {
  title: string; subtitle?: string; onClose: () => void; width?: number; children: React.ReactNode;
}) {
  return (
    <Dialog isOpen onOpenChange={(open) => { if (!open) onClose(); }} purpose="form" width={width} maxHeight="90dvh">
      <div className="ct">
        <DialogHeader title={title} subtitle={subtitle} onOpenChange={(open) => { if (!open) onClose(); }} />
        <div className="pt-4">{children}</div>
      </div>
    </Dialog>
  );
}
