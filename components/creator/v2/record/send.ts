// The send step's pure parts: what the progress line says, how far the bar
// is, and which clip or picture to point at when this phone has lost a file.
import { blockRanges, type VideoDocument } from '../../../../lib/edit-document';

export type SendPhase = 'idle' | 'uploading' | 'saving' | 'sending';

/** The line under the title while a send runs. */
export function sendStep(phase: SendPhase, uploaded: number, total: number, failed: number): string {
  if (phase === 'uploading') {
    if (failed > 0) return failed === 1 ? 'A clip did not upload' : `${failed} clips did not upload`;
    return total > 0 ? `Uploading ${Math.min(uploaded + 1, total)} of ${total}` : 'Uploading';
  }
  if (phase === 'saving') return 'Saving';
  return 'Sending';
}

/** How far along a send is, 0 to 1: uploads fill the first 70%. */
export function sendProgress(phase: SendPhase, uploaded: number, total: number): number {
  if (phase === 'uploading') return (total > 0 ? Math.max(0, Math.min(1, uploaded / total)) : 0.1) * 0.7;
  if (phase === 'saving') return 0.8;
  if (phase === 'sending') return 0.92;
  return 0;
}

/** What the first asset this phone has lost is called on screen, and what to select so the creator can see it. */
export function missingTarget(doc: VideoDocument, missing: readonly string[]): { label: string; blockId: string | null; overlayId: string | null } | null {
  const gone = new Set(missing);
  const range = blockRanges(doc).find((r) => r.block.cells.some((c) => gone.has(c.assetId)));
  if (range) return { label: `Clip ${doc.blocks.indexOf(range.block) + 1}`, blockId: range.block.id, overlayId: null };
  const overlay = doc.overlays.find((o) => o.kind === 'image' && gone.has(o.assetId));
  if (overlay) return { label: 'A picture', blockId: null, overlayId: overlay.id };
  return null;
}
