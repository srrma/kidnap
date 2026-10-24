/**
 * Turning a segmented stream into one file.
 *
 * EXT-X-MAP, EXT-X-BYTERANGE and a key that rotates part way through a
 * playlist are all handled by the library rather than by a parser here.
 *
 * The conversion is a packet copy. Media data is moved into a new container
 * without being decoded and re-encoded, so the saved file is bit-identical to
 * what was streamed, at the quality that was streamed.
 *
 * Two hosts for the same code: an offscreen document on Chromium, so a job
 * survives the panel closing, and the panel page on Firefox, which has no
 * offscreen document.
 */

import {
  ALL_FORMATS,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  UrlSource,
} from 'mediabunny';
import { on, post } from '../bus/protocol';

interface Job {
  url: string;
  filename: string;
  concurrency: number;
  input?: Input;
  output?: Output;
  conversion?: Conversion;
  cancelled: boolean;
}

const jobs = new Map<string, Job>();

/**
 * Extension pages hold host permissions, so a cross-origin fetch is not a CORS
 * problem here. Credentials are included so segments and AES keys the user is
 * already entitled to are fetched the same way the page fetched them.
 */
function source(url: string, concurrency: number): UrlSource {
  return new UrlSource(url, {
    requestInit: { credentials: 'include' },
    parallelism: concurrency,
    getRetryDelay: (attempt) => Math.min(2 ** attempt, 10),
  });
}

async function run(jobId: string, job: Job): Promise<void> {
  post('assemble:progress', { jobId, progress: 0.02, detail: 'Reading the manifest' });

  const input = new Input({ source: source(job.url, job.concurrency), formats: ALL_FORMATS });
  job.input = input;
  post('assemble:progress', { jobId, progress: 0.05, detail: 'Fetching segments' });

  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
    target: new BufferTarget(),
  });
  job.output = output;

  const conversion = await Conversion.init({
    input,
    output,
    /* Copy encoded packets wherever the container allows it. */
    copy: { mode: 'preferred', shiftTolerance: 0.1 },
    tracks: 'primary',
  });
  job.conversion = conversion;

  /*
   * A cancel can arrive before this point, when there is no conversion to
   * cancel and the flag is the only record of the request. Reading the manifest
   * is the longest wait in the job, so the flag is checked wherever the
   * conversion first becomes available, and again once the work is done.
   */
  if (job.cancelled) return;

  if (!conversion.isValid) {
    throw new Error(
      conversion.discardedTracks
        .map((track) => `${track.track.type}: ${track.reason}`)
        .join(', ') || 'The stream carries nothing this browser can save',
    );
  }

  conversion.onProgress = (progress) => {
    post('assemble:progress', {
      jobId,
      progress: 0.05 + Math.min(progress, 1) * 0.9,
      detail: 'Fetching segments',
    });
  };

  await conversion.execute();

  if (job.cancelled) return;

  post('assemble:progress', { jobId, progress: 0.98, detail: 'Finishing the file' });
  const buffer = (output.target as BufferTarget).buffer;
  if (!buffer) throw new Error('The stream produced no data');

  const blob = new Blob([buffer], { type: 'video/mp4' });
  post('assemble:done', { jobId, blobUrl: URL.createObjectURL(blob), filename: job.filename });
}

export function startAssembling(): void {
  /*
   * The host is new. Any stream job still marked running belongs to a
   * previous host that died with its page, and the background fails it on
   * this announcement rather than leaving a row that hangs forever.
   */
  post('assembler:boot', undefined);

  on('assemble:start', (payload) => {
    const job: Job = {
      url: payload.url,
      filename: payload.filename,
      concurrency: Math.max(1, Math.min(12, payload.concurrency)),
      cancelled: false,
    };
    jobs.set(payload.jobId, job);

    void run(payload.jobId, job)
      .catch((error: unknown) => {
        /* A cancelled conversion rejects. Reporting that as a failure would
           overwrite the cancelled state the panel is already showing. */
        if (job.cancelled) return;
        post('assemble:failed', { jobId: payload.jobId, error: describe(error) });
      })
      .finally(() => {
        /* The BufferTarget holds the whole assembled file, so a finished job
           left in the map holds that file for the life of the document. */
        jobs.delete(payload.jobId);
        void job.input?.dispose();
      });
  });

  on('assemble:cancel', ({ jobId }) => {
    const job = jobs.get(jobId);
    if (!job) return;
    job.cancelled = true;
    void job.conversion?.cancel().catch(() => {});
  });

  addEventListener('unload', () => {
    for (const job of jobs.values()) {
      job.cancelled = true;
      void job.conversion?.cancel().catch(() => {});
      void job.input?.dispose();
    }
    jobs.clear();
  });
}

function describe(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/fetch|network|load failed/i.test(message)) {
    return 'The stream could not be fetched. The link may have expired; reload the page and try again.';
  }
  /*
   * Only claimed when the failure says so. Matching a bare "key" also caught a
   * signed key parameter and a key URL that 403'd, and told the user their
   * stream was encrypted when it had expired like every other link.
   */
  if (/\bdecrypt|\bencrypt/i.test(message)) {
    return 'This stream is encrypted and cannot be saved.';
  }
  return message;
}
