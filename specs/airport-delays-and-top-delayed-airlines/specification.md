# Support staff see an airport's delayed departures and the airlines with the most delays

The dashboard (`/dashboard.html`, see `specs/flight-delays-dashboard/specification.md`) answers
"which flights leaving this airport are delayed, and by how much" from an airport code, and shows,
without any search, which airlines have the most delayed flights right now.

## Acceptance Criteria

Terms: a flight's *current status* is its latest delay event, as already defined for the flight
status lookup (latest `RECORDED_AT`, the higher event id on equal timestamps, no event = on time). A
flight is *delayed right now* when its current status is `DELAYED`. Its *delay* is the delay in minutes
of that latest event.

### Delayed departures per airport

- The dashboard has a search box for an airport code, next to the existing airline and flight searches.
- A valid airport code shows every flight that departs from that airport (its departure airport) and is
  delayed right now, each with its flight number, airline name, arrival airport code and delay in
  minutes. Example with the seed data: `ZRH` shows `LX100` (15 min) and `LX318` (10 min).
- Flights that arrive at the airport, but depart elsewhere, are not listed. Example: `ZRH` doesn't list
  `EK85`, `OS412` or `SQ345`.
- Flights whose current status is on time or cancelled are not listed, also when an earlier event of
  theirs was `DELAYED`. Example: `FRA` lists `LH200` (30 min), not the cancelled `LH400`.
- A flight that was delayed and whose latest event is now `DELAYED` again with another value shows only
  the latest delay. Example: `LHR` lists `BA456` with 40 minutes.
- The list is ordered by delay, longest first; equal delays by flight number, ascending.
- The code is matched case-insensitively and with surrounding whitespace ignored: ` zrh ` gives the same
  result as `ZRH`.
- A code that flights depart from, but none of them delayed right now, shows a clear "no delayed
  departures from `<CODE>`" message, not an empty area. Example: `AMS`.
- A well-formed code from which no flight departs shows a clear "airport `<CODE>` not found" message.
  Example: `XYZ`.
- A blank code, or one that isn't exactly three letters after trimming (for example `ZR`, `ZRHX`, `Z1H`),
  shows a clear "invalid airport code" message and doesn't search. The JSON endpoint answers it with
  `400`, never `500`.
- The JSON endpoint behind the search answers a known airport with `200` and the list (also when it is
  empty, see the `AMS` case), and an airport no flight departs from with `404`, like the existing
  airline and flight lookups.

### Airlines with the most delayed flights

- When the dashboard loads, without any input, it shows the airlines with the most flights delayed right
  now, each with its code, name and number of delayed flights.
- At most 5 airlines are shown, ordered by number of delayed flights, most first; equal counts by
  airline code, ascending. Example with the seed data: `LX` (2), then `AC`, `AY`, `BA`, `LH` (1 each).
- Airlines with no flight delayed right now are not shown. If no airline has a delayed flight, the
  section shows a clear "no delayed flights right now" message, and the JSON endpoint returns `200`
  with an empty list.
- A cancelled flight or a flight whose latest event is on time doesn't count, also when an earlier event
  was `DELAYED`. Example: `LH400` doesn't count for `LH`.
- Reloading the page shows the ranking from the data as stored at that moment.

### Unchanged behaviour

- `GET /delays` (with and without `airline_code`), `GET /airlines/{code}/overview`,
  `GET /flights/{flightNumber}/status`, and the airline and flight searches on the page answer exactly
  as before.
- What the page shows comes from the stored data, not from hand-entered or mocked values.

## Constraints

- Same page and style as the existing dashboard: plain HTML and inline script, no frontend framework,
  no build step, no new dependency, no login.
- Read-only: nothing is written to the data.
- Finding an airport's delayed departures must not scan all delay events per request flight by flight
  (no one-query-per-flight); the existing `delay_events` index on (`FLIGHT_ID`, `RECORDED_AT`) and
  the batch lookup `GET /delays` already uses are the model.

## Non-goals

- Airport names, cities or timezones (blocked on the airport dataset, `backlog/TASK-4`).
- Delayed arrivals per airport.
- Filtering by date, time window or scheduled time; paging; a configurable number of airlines.
- Automatic refresh, push or streaming updates.
- Ranking by total or average delay minutes.

## Assumptions

- **"Right now"** means a flight's current status (its latest event), not a wall-clock window: the seed
  data is from February 2024, so filtering on today's date would always show nothing.
- **"Airport code"** is the three-letter IATA code stored as a flight's departure airport. Without an
  airport reference dataset, an airport is "known" when at least one flight departs from it.
- **"Most delayed flights"** counts flights delayed right now per airline, not delay minutes.
- **How many airlines**: the request names no number; 5 is assumed, with ties at the cut-off broken by
  airline code so the result is deterministic.
- **Delay shown** is the integer delay in minutes, exactly as stored, without rounding or reformatting.
- **Endpoint names** are left to the design; they follow the existing ones (for example
  `GET /airports/{code}/delayed-departures` and `GET /airlines/most-delayed`).
- No clarifying questions could be asked (unattended run); the assumptions above replace them.

## Risks

- A `DELAYED` event without delay minutes isn't in the seed data, but the schema allows it. Such a
  flight is still listed and counted, with its delay shown as "unknown", not `0` and not an error; it
  sorts after all flights with a delay.
- Ranking all airlines needs every flight's current status; with much more data than the seed this
  must stay a bounded number of queries, not one per flight.
