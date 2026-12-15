---
'@arki/schedule': patch
---

`schedule({ paused: [...] })` and `createScheduleRuntime({ paused: [...] })` take a list of schedule names the clock never fires. A paused schedule gets no timer and no durable registration, but stays in `scheduler.names` and still runs on `trigger(name)`. An app parks a job with one line and keeps a way to run it by hand. A name no schedule has throws `ARKI_SCHEDULE_E001` at boot, so a typo cannot leave a job running. On a bare runtime the names are typed from its schedules.

Docs: `docs/reference/dot.md` (Pause some schedules), the agent guide task map and `llms.txt`.
no demo impact: no demo pauses a schedule.
