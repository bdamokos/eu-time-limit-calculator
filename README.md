# EU Date Calculator

A web-based calculator that implements date calculation rules according to [EU Regulation 1182/71](https://eur-lex.europa.eu/eli/reg/1971/1182/oj).

## Live Demo

Try it out: [EU Date Calculator on GitHub Pages](https://bdamokos.github.io/eu-time-limit-calculator/)

## Features

- Calculate end dates based on periods (hours, days, weeks, months, years)
- Support for working days calculation (excluding weekends and holidays)
- **Holiday System Selection**: Choose from EU Member State public holidays or EU institution calendars
  - All 27 EU Member States with official 2026 and 2027 public holidays
  - European Parliament holiday calendar
  - European Commission holiday calendar
- Visual calendar display showing period calculation with holidays highlighted
- Multiple date format options
- Retroactive period calculation support
- Not (yet) implemented: partial months

## Holiday Data Sources

2026 public holiday data from:
- **EU Member States**: [Public holidays 2026, PUB/2025/1503, OJ C, C/2025/6771, 22.12.2025, ELI: http://data.europa.eu/eli/C/2025/6771/oj (BG, ES, CS, DA, DE, ET, EL, EN, FR, GA, HR, IT, LV, LT, HU, MT, NL, PL, PT, RO, SK, SL, FI, SV)](http://data.europa.eu/eli/C/2025/6771/oj)
- **European Parliament**: [Official Notice (Luxembourg, 10 October 2025)](https://www.europarl.europa.eu/traineeships/welcomePack/holidays-2026_en.pdf)
- **European Commission**: [OJ C, C/2025/4103, 24.7.2025](https://eur-lex.europa.eu/eli/C/2025/4103/oj) 

2027 public holiday data from:
- **EU Member States**: [Public holidays 2027, PUB/2026/1447, OJ C, C/2026/6571, 11.12.2026, ELI: http://data.europa.eu/eli/C/2026/6571/oj](https://eur-lex.europa.eu/eli/C/2026/6571/oj/eng)
- **European Parliament**: [Official Notice (Luxembourg, 2 July 2026)](https://www.europarl.europa.eu/traineeships/welcomePack/holidays-2027_en.pdf)
- **European Commission**: [OJ C, C/2025/4102, 24.7.2025, ELI: http://data.europa.eu/eli/C/2025/4102/oj](https://eur-lex.europa.eu/eli/C/2025/4102/oj/eng)

2028 public holiday data from:
- **European Commission**: [OJ C, C/2026/3802, 14.7.2026, ELI: http://data.europa.eu/eli/C/2026/3802/oj](https://eur-lex.europa.eu/eli/C/2026/3802/oj/eng)

## Usage

1. Select an event date and time
2. Choose period type (hours, days, working days, weeks, months, years) and value
3. Select appropriate holiday system in Settings (⚙️):
   - Choose your relevant EU Member State
   - Or select European Parliament/Commission for EU institutional work
4. Click "Calculate" to see the result with visual calendar

## JavaScript Module

The calculation engine is also available as a standalone ES module that can be imported from another static page:

```html
<script type="module">
  import { calculateDeadline } from 'https://bdamokos.github.io/eu-time-limit-calculator/calculator.js';

  const response = await calculateDeadline({
    date: '2025-04-03',
    period: 2,
    type: 'days',
    holidays: 'EP',
    format: 'iso'
  });

  console.log(response);
</script>
```

The module returns plain JSON-compatible objects. It loads public holiday data from the repository's `holiday-data/` directory relative to `calculator.js`, so it works when imported from GitHub Pages without a server-side API.

Supported options:

- `date`: event date in `YYYY-MM-DD` format
- `time`: event time in `HH:MM` format, required for `type: 'hours'`
- `period`: non-zero integer period value; negative values calculate retroactively
- `type`: `hours`, `working-days`, `days`, `weeks`, `months`, or `years`
- `holidays`: optional holiday system code, default `EP`
- `format`: optional display format, default `dmy-text`

Working-day periods must be non-zero safe integers from -10,000 to 10,000.
Both engines stop after 50,000 calendar iterations per working-day calculation,
or if a date becomes invalid or stops advancing. The browser displays these errors
in the result area. `calculateDeadline` returns `{ ok: false, errors, input }`;
direct `calculatePeriod` calls reject with an error.

All other period types also require non-zero safe integers. Both engines limit
calendar distance from the event day to each start/end date to 50,000 days
(in either direction), checked before daily counting or holiday-year allocation.
A general calculation shares a 50,000-iteration budget across counting and
working-day extensions; an inclusive count or extension can reach that budget
before the span limit. Dates must stay valid and date walks must advance.
Exported holiday-coverage checks also reject spans over 50,000 calendar days.
These limits use local calendar days, so daylight-saving changes do not alter
them. Rejected calculations use the same browser alert and module error response
above and never return partial counts. Numeric strings are parsed in full;
malformed values such as `2days` and unsafe values such as `1e21` are rejected.

## Legal Implementation

This calculator implements the time calculation rules from **EU Regulation 1182/71**:

- **Article 3(1)**: Event day/hour exclusion
- **Article 3(2)**: Period calculation methods
- **Article 3(4)**: Extension to next working day when period ends on non-working day
- **Article 3(5)**: Minimum two working days requirement

**Court Interpretation**: The calculator incorporates the interpretation from [**Case C-171/03**](https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX:62003CJ0171), which establishes that for periods expressed in weeks, months, or years, Article 3(2)(c) takes precedence over Article 3(1). This means such periods start from the event day itself rather than excluding it.

**Disclaimer**: For educational purposes only - not legal advice.
