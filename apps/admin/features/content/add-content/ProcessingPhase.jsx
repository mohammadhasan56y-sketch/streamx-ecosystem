'use client';
import { Badge } from '@/components/ui';
import { stageOfSignal } from '@/features/content/upload-signal';

// Phase 3 · Processing — deliberately simple: one big %, one
// bar, one stage line (Pending -> Fetching amber -> Downloading %
// → Encoding → Ready; direct upload swaps Fetching/Downloading
// for Uploading). The % is only ever the server's own progress —
// no signal yet shows an indeterminate bar and says so.
export const STAGE_LABELS = {
  pending: 'Pending', fetching: 'Fetching', downloading: 'Downloading',
  uploading: 'Uploading', encoding: 'Encoding', ready: 'Ready',
  failed: 'Failed',
};
export function stageSteps(kind) {
  return kind === 'direct'
    ? ['pending', 'uploading', 'encoding', 'ready']
    : ['pending', 'fetching', 'downloading', 'encoding', 'ready'];
}
export function StageLine({ kind, stage }) {
  const steps = stageSteps(kind);
  const cur = stage === 'failed' ? -1 : steps.indexOf(stage);
  return (
    <div className="sxac-stageline bn" aria-label="Processing stage">
      {steps.map((s, i) => (
        <span key={s} className={`stg${stage === 'failed' && i === 0
          ? ' fail' : i < cur || stage === 'ready' ? ' done'
          : i === cur ? ` now${s === 'fetching' ? ' fetch' : ''}` : ''}`}>
          {STAGE_LABELS[s]}{s === 'ready' && stage === 'ready' ? ' ✓' : ''}
        </span>
      ))}
    </div>
  );
}
export function StagesInline({ kind, stage, progress }) {
  const steps = stageSteps(kind);
  const cur = steps.indexOf(stage);
  return (
    <div className="sxac-stages bn">
      {steps.map((s, i) => (
        <span key={s} className={stage === 'failed'
          ? (i === 0 ? 'on red' : '')
          : i < cur || stage === 'ready' ? 'done'
          : i === cur ? `on ${s === 'fetching' ? '' : s === 'encoding'
            ? 'violet' : s === 'ready' ? 'green' : 'blue'}` : ''}>
          {STAGE_LABELS[s]}
          {i === cur && progress != null && s !== 'ready'
            ? ` ${progress}%` : ''}
          {i < steps.length - 1 ? ' →' : ''}
        </span>
      ))}
    </div>
  );
}

export function ProcessingPhase({ f, sourceType, source, signal,
  sourceCheck, publishQueued, published, dest, onRetry, retryBusy,
  publishReady, publishBlockers }) {
  const kind = sourceType === 'direct' ? 'direct'
    : sourceType === 'remote' ? 'remote'
    : sourceType === 'none' ? 'none' : 'embed';
  const embedBroken = kind === 'embed'
    && sourceCheck?.status === 'broken';
  const rawStage = embedBroken ? 'failed'
    : kind === 'none' ? 'pending'
    : kind === 'embed' && !signal
      ? (source?.link ? 'ready' : 'pending')
    : stageOfSignal(signal, kind);
  const notReady = !published && rawStage === 'ready' && !publishReady;
  const stage = notReady ? 'pending' : rawStage;
  const progress = signal?.progress ?? null;
  const pct = stage === 'ready' ? 100 : progress;
  const barCls = stage === 'ready' ? 'done' : stage === 'failed' ? 'fail'
    : stage === 'fetching' || stage === 'pending' ? 'fetch'
    : stage === 'encoding' ? 'proc' : '';
  const where = kind === 'none' ? 'No source'
    : kind === 'embed' ? 'Embed provider'
    : source.dest === 'bunny' ? 'Bunny Stream' : 'Cloudflare R2 + Oracle';
  const stageText = embedBroken ? 'Broken'
    : stage === 'ready' ? 'Ready ✓'
    : stage === 'failed' ? 'Failed'
    : notReady || kind === 'none' ? 'Not ready'
    : `${STAGE_LABELS[stage] || 'Processing'}…`;
  return (
    <>
      {published ? (
        <div className="sxac-banner pub bn">
          <span><b>Published.</b> It is live on the website.</span>
        </div>
      ) : embedBroken ? (
        <div className="sxac-banner fail bn" role="alert">
          <span><b>Broken embed link.</b> The title is in
            Library → Broken, not live. Fix the link/provider
            in Media &amp; Watch Source, then publish again.</span>
        </div>
      ) : stage === 'failed' ? (
        <div className="sxac-banner fail bn" role="alert">
          <span><b>Processing failed.</b> {signal?.note
            || 'No reason from the server — see Library → Draft / Processing.'}</span>
          {kind === 'remote' ? (
            <button type="button" className="btn sm bn" disabled={retryBusy}
              style={{ marginLeft: 'auto' }} onClick={onRetry}>
              {retryBusy ? <span className="spin" /> : null}Start Upload again</button>
          ) : null}
        </div>
      ) : stage !== 'ready' && kind !== 'embed' ? (
        <div className="sxac-banner proc bn">
          <span>Processing — it keeps running if you close this,
            and the title stays in <b>Processing</b>.
            {publishQueued
              ? ' Publish is queued — it goes live when complete.' : ''}</span>
        </div>
      ) : null}
      <div className="sxac-grid sxac-g-wide">
        <div className="sxac-col">
          <div className="card">
            <div className="sxac-bigpct">
              <span className="pct">{pct != null ? `${pct}%` : '…%'}</span>
              <small className="bn">{stageText}</small>
              <span style={{ marginLeft: 'auto' }}>
                {stage === 'ready' ? <Badge tone="green">Ready ✓</Badge>
                  : stage === 'failed' ? <Badge tone="red">Failed</Badge>
                  : notReady || kind === 'none'
                    ? <Badge tone="amber">Not ready</Badge>
                    : <Badge tone="blue">Processing</Badge>}
              </span>
            </div>
            <div className="sxac-bigbar" role="progressbar"
              aria-valuenow={pct ?? undefined} aria-valuemin={0}
              aria-valuemax={100} aria-label="Processing progress">
              <i className={`${barCls}${pct == null && stage !== 'failed'
                ? ' indet' : ''}`}
                style={pct != null ? { width: `${pct}%` } : undefined} />
            </div>
            <StageLine kind={kind} stage={stage} />
            <p className="bn" style={{ margin: '14px 0 0', color: 'var(--muted)', fontSize: 13 }}>
              {kind === 'none'
                ? 'No watch source yet — add one in Media & Watch Source. Without a source the title stays in Draft.'
                : notReady
                ? `Not ready to publish yet — still needed: ${(publishBlockers || []).join(', ') || 'title, poster and a watch source'}.`
                : kind === 'embed'
                ? 'Embed source needs no processing. Publish when the checklist passes.'
                : signal?.note
                  || (signal && !signal.hasSignal
                    ? 'No status from the server yet — this page updates live, no reload needed.'
                    : 'Live updates from the server — no reload needed.')}
              {signal?.queue != null ? ` Queue #${signal.queue}.` : ''}
              {signal?.at
                ? ` Last check ${new Date(signal.at).toLocaleTimeString()}.` : ''}
            </p>
          </div>
        </div>
        <div className="sxac-col sxac-fixedcol">
          <div className="card">
            <div className="sxac-kv" style={{ borderTop: 0, paddingTop: 0 }}>
              <span>Where</span><b>{where}</b></div>
            <div className="sxac-kv"><span>Status</span>
              <b>{stageText}{pct != null && stage !== 'ready' ? ` · ${pct}%` : ''}</b></div>
            <div className="sxac-kv"><span className="bn">Publish</span>
              <b className="bn">{published ? 'Published ✓'
                : publishQueued ? 'Queued — live when complete'
                : 'Not yet'}</b></div>
            <div className="sxac-kv"><span>If you close now</span>
              <b>{dest === 'published' ? 'Stays Published'
                : dest === 'processing' ? 'Stays in Processing'
                : dest === 'broken' ? 'Stays in Broken'
                : 'Stays in Draft'}</b></div>
            <p className="bn" style={{ margin: '12px 0 0', color: 'var(--faint)', fontSize: 12.5 }}>
              If it fails, the reason shows here.
            </p>
            {f.sxId ? (
              <div className="sxac-kv"><span>SX ID</span>
                <b><span className="sxid">{f.sxId}</span></b></div>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );
}
