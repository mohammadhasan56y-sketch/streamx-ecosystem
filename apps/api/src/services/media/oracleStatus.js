'use strict';
// ONE Oracle worker status for dashboard + system. The source of
// truth is the saved 'oracle' API key: no key / not ready means the
// worker is NOT connected, whatever old processing jobs say. Only a
// ready key lets queue state refine it (processing/failed/ready).
const { q } = require('../../repositories/db');
const { providerBestStatus } = require('./providerInstances');

async function oracleStatus() {
  const [keyStatus, jobs] = await Promise.all([
    // Any ready Oracle instance counts (unlimited instances).
    providerBestStatus('oracle').catch(() => 'not_connected'),
    // Oracle queue truth: only Oracle/R2 jobs (a Bunny upload
    // is not Oracle running), only while the title is really
    // processing and not trashed — stale job rows from a
    // finished/trashed title never inflate running/queued.
    q(`SELECT count(*) FILTER (WHERE j.step IN ('downloading','encoding','uploading','audio_import'))::int AS running,
              count(*) FILTER (WHERE j.step='queued')::int AS queued,
              count(*) FILTER (WHERE j.step='failed'
                AND t.processing_status='failed')::int AS failed
       FROM processing_jobs j JOIN titles t ON t.id=j.title_id
       WHERE t.status <> 'trash'
         AND COALESCE(j.provider,'r2_oracle')
             IN ('oracle','r2_oracle','r2')
         AND (j.step='failed' OR t.processing_status='processing')`)
      .catch(() => q(`SELECT count(*) FILTER (WHERE step IN ('downloading','encoding','uploading','audio_import'))::int AS running,
              count(*) FILTER (WHERE step='queued')::int AS queued,
              count(*) FILTER (WHERE step='failed')::int AS failed
       FROM processing_jobs`)
        .catch(() => ({ rows: [{ running: 0, queued: 0, failed: 0 }] }))),
  ]);
  const { running, queued, failed } = jobs.rows[0];
  const connected = keyStatus === 'ready';
  const status = !connected ? keyStatus
    : failed > 0 ? 'failed' : running > 0 ? 'processing' : 'ready';
  return { status, connected, key_status: keyStatus, running, queued,
    pending: queued, failed,
    note: connected ? null
      : 'Oracle worker not connected — add its key in API Keys' };
}
module.exports = { oracleStatus };
