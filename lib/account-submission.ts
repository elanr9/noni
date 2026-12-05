import { useSyncExternalStore } from 'react';

import {
  submitCreatorAccount,
  uploadVerificationAsset,
  type VerificationUploadKind,
} from './creator-accounts-api';
import { refreshSetupState } from './setup';

/**
 * Warm-up proof uploads run detached from the screen that started them, so a
 * creator sees "Application submitted" straight away and can leave. The state
 * lives in a module store rather than component state because the screen is
 * usually gone long before the upload finishes, and a silent failure would let
 * someone believe they had applied when nothing reached the queue.
 */

export type AccountSubmissionStatus = 'idle' | 'sending' | 'failed';

export type AccountSubmission = {
  status: AccountSubmissionStatus;
  error: string | null;
  /** The campaign it was sent for: no other campaign shows its progress or its failure. */
  companyId: string | null;
};

type LocalFile = { uri: string; mimeType: string };

export type AccountSubmissionInput = {
  companyId: string;
  creatorId: string;
  tiktokHandle: string;
  instagramHandle: string;
  /** Null since the accounts are read from the connection: no profile screenshot is asked for. */
  instagramScreenshotPath: string | null;
  tiktokScreenshotPath: string | null;
  /** A newly picked file, or the path already stored from an earlier submit. */
  instagramRecording: LocalFile | { path: string };
  tiktokRecording: LocalFile | { path: string };
};

/** What a creator is told when storage turns a recording away for its size. Sending the same file again cannot work. */
export const TOO_BIG = 'That recording is too big. Pick it again.';

const IDLE: AccountSubmission = { status: 'idle', error: null, companyId: null };

let snapshot: AccountSubmission = IDLE;
let lastInput: AccountSubmissionInput | null = null;
const listeners = new Set<() => void>();

function setSnapshot(next: AccountSubmission): void {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): AccountSubmission {
  return snapshot;
}

export function useAccountSubmission(): AccountSubmission {
  return useSyncExternalStore(subscribe, getSnapshot);
}

export function clearAccountSubmission(): void {
  lastInput = null;
  setSnapshot(IDLE);
}

async function resolvePath(
  companyId: string,
  creatorId: string,
  kind: VerificationUploadKind,
  file: LocalFile | { path: string },
): Promise<string> {
  if ('path' in file) return file.path;
  return uploadVerificationAsset({
    companyId,
    creatorId,
    kind,
    localUri: file.uri,
    contentType: file.mimeType,
  });
}

async function run(input: AccountSubmissionInput): Promise<void> {
  const instagramRecordingPath = await resolvePath(
    input.companyId,
    input.creatorId,
    'instagram-recording',
    input.instagramRecording,
  );
  const tiktokRecordingPath = await resolvePath(
    input.companyId,
    input.creatorId,
    'tiktok-recording',
    input.tiktokRecording,
  );
  await submitCreatorAccount({
    companyId: input.companyId,
    creatorId: input.creatorId,
    tiktokHandle: input.tiktokHandle,
    instagramHandle: input.instagramHandle,
    instagramRecordingPath,
    tiktokRecordingPath,
    instagramScreenshotPath: input.instagramScreenshotPath,
    tiktokScreenshotPath: input.tiktokScreenshotPath,
  });
  await refreshSetupState(input.companyId, input.creatorId);
}

/**
 * Starts the send. The store carries its progress for screens that only watch;
 * the promise tells the screen that started it how it ended: null once the
 * recordings and the request are on the server, else what to tell the creator.
 */
export function startAccountSubmission(input: AccountSubmissionInput): Promise<string | null> {
  lastInput = input;
  setSnapshot({ status: 'sending', error: null, companyId: input.companyId });
  return run(input)
    .then(() => {
      setSnapshot(IDLE);
      return null;
    })
    .catch((e: unknown) => {
      const raw = e instanceof Error ? e.message : '';
      // Storage's own words for a file past its limit mean nothing to a creator.
      const error = /maximum allowed size|too large|413/i.test(raw) ? TOO_BIG : raw || 'The upload did not finish.';
      setSnapshot({ status: 'failed', error, companyId: input.companyId });
      return error;
    });
}

export function retryAccountSubmission(): void {
  if (lastInput === null) return;
  void startAccountSubmission(lastInput);
}
