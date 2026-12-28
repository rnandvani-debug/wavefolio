// Chart structure: asks for a separate build at 4:30, 5:15 and 6:30 PM IST, after the daily refresh has finished, so that job is never slowed down.
// SWITCHED OFF: no schedule is exported and STRUCTURE_HOOK_URL is not set. To switch on, create a build hook whose title contains "structure",
// save its address as STRUCTURE_HOOK_URL, set STRUCTURE_SCAN=1, and rename `scheduleWhenApproved` to `config`.
// 3:45 PM is the time of the check, not proof that data is final: the job itself compares the last settled candle with the exchange calendar and
// keeps the last good copy when the session is not there yet. A repeat for a finished session does nothing.
export default async () => {
  const url = process.env.STRUCTURE_HOOK_URL; if (!url || process.env.STRUCTURE_SCAN !== '1') return new Response('Structure job is off', { status: 200 });
  const r = await fetch(url, { method: 'POST' }); return new Response('Structure hook: ' + r.status);
};
export const scheduleWhenApproved = { schedule: '0 11 * * 1-5', repeats: ['45 11 * * 1-5', '0 13 * * 1-5'] };
