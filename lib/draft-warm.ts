// A draft's row and its saved edit, read once and shared: Home reads them as soon as it shows a draft, so the tap
// that opens one has nothing left to wait for. The screen that works out where a draft goes and the editor itself
// take the same read instead of each asking again.
import { loadProject, onProjectChange, type CreatorProject } from './projects-api';
import { getAssignment, type AssignmentWithBrief } from './tasks-api';

/** A read older than this is made again. A save made in the app drops the read at once. */
const FRESH_MS = 5 * 60_000;
/** Asked to read afresh this soon after a read, the read just made stands. */
const JUST_READ_MS = 3000;

type Held = { at: number; companyId: string; ready: boolean; assignment: Promise<AssignmentWithBrief | null>; project: Promise<CreatorProject | null> };
const held = new Map<string, Held>();

/** Start reading a draft now, or keep the read already made. `again` reads it afresh. */
export function warmDraft(companyId: string, assignmentId: string, again = false): Held {
  const hit = held.get(assignmentId);
  const age = hit && hit.companyId === companyId ? Date.now() - hit.at : Infinity;
  if (hit && age < (again ? JUST_READ_MS : FRESH_MS)) return hit;
  const entry: Held = { at: Date.now(), companyId, ready: false, assignment: getAssignment(companyId, assignmentId), project: loadProject(companyId, assignmentId) };
  held.set(assignmentId, entry);
  const drop = () => {
    if (held.get(assignmentId) === entry) held.delete(assignmentId);
  };
  // A read that failed is never kept: the next ask tries again.
  Promise.all([entry.assignment, entry.project]).then(() => {
    entry.ready = true;
  }, drop);
  return entry;
}

/** The draft is read and waiting: opening it needs no network. */
export function draftReady(companyId: string, assignmentId: string): boolean {
  const hit = held.get(assignmentId);
  return !!hit && hit.ready && hit.companyId === companyId && Date.now() - hit.at < FRESH_MS;
}

/** The draft changed or is gone: what was read is no longer true. */
export function forgetDraft(assignmentId: string): void {
  held.delete(assignmentId);
}

// A saved edit that is written or removed anywhere in the app makes the read of it stale.
onProjectChange(forgetDraft);
