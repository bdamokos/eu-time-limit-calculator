// Set timezone to UTC for consistent testing
process.env.TZ = 'UTC';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const {
  calculatePeriod,
  renderCalendar,
  setHolidaySystem,
  getHolidaySystem
} = require('./script.js');

function iso(date) {
    return date.toISOString();
}

function testBoundedCalendarRendering() {
    let allocations = 0;
    function element() {
        assert(++allocations <= 2000, 'Calendar DOM allocation must stay bounded');
        return {
            children: [],
            style: {},
            classList: { add() {} },
            appendChild(child) { this.children.push(child); },
            replaceChildren() { this.children = []; }
        };
    }
    const container = element();
    const previousDocument = global.document;
    global.document = {
        getElementById(id) {
            assert.strictEqual(id, 'calendar-container');
            return container;
        },
        createElement: element
    };

    function check(start, end, expectedMonths, skippedMonths = 0) {
        allocations = 0;
        const startDate = new Date(start);
        const finalEndDate = new Date(end);
        renderCalendar({ startDate, finalEndDate, initialEndDate: finalEndDate, eventDate: startDate });
        assert.strictEqual(container.children.length, 2, 'Re-render must replace the previous calendar');
        const children = container.children[1].children;
        const months = children.filter(child => child.className === 'calendar-month-wrapper');
        assert.strictEqual(months.length, expectedMonths);
        const gaps = children.filter(child => child.className === 'calendar-time-jump');
        assert.strictEqual(gaps.length, skippedMonths ? 1 : 0);
        if (skippedMonths) {
            assert.strictEqual(children[1], gaps[0], 'Time jump must appear between endpoint calendars');
            assert.strictEqual(gaps[0].textContent, `Time jump: ${skippedMonths} months not shown`);
        }
        const endpoints = [new Date(Math.min(startDate, finalEndDate)), new Date(Math.max(startDate, finalEndDate))];
        [months[0], months[months.length - 1]].forEach((month, index) => {
            assert.strictEqual(month.children[0].textContent,
                endpoints[index].toLocaleString('default', { month: 'long', year: 'numeric' }));
        });
        assert(months[0].children[1].children.some(week => week.children.some(day => day.textContent === 1)),
            'The actual day grid must still render');
    }

    try {
        check('2025-01-01', '2025-12-31', 12);
        check('2025-01-01', '2026-01-31', 2, 11);
        check('2025-12-31', '2026-01-01', 2);
        check('2025-01-01', '9999-12-31', 2, 95700 - 2);
        check('9999-12-31', '2025-01-01', 2, 95700 - 2);
        check('2025-02-01', '2025-02-28', 1);
    } finally {
        if (previousDocument === undefined) delete global.document;
        else global.document = previousDocument;
    }
}

// Article 3(1) - skipping the event hour/day
async function testArticle31() {
    const hourRes = await calculatePeriod(new Date('2025-04-03T14:18:30Z'), 2, 'hours');
    assert(hourRes.appliedRules.some(r => r.startsWith('Article 3(1)')), 'Article 3(1) not applied for hours');
    assert.strictEqual(iso(hourRes.finalEndDate), '2025-04-03T16:59:59.999Z');

    const dayRes = await calculatePeriod(new Date('2025-04-03T14:18:30Z'), 2, 'days');
    assert(dayRes.appliedRules.some(r => r.startsWith('Article 3(1)')), 'Article 3(1) not applied for days');
    assert.strictEqual(iso(dayRes.finalEndDate), '2025-04-07T23:59:59.999Z');
}

async function testStandaloneModule() {
    const calculator = await import('./calculator.js');

    const response = await calculator.calculateDeadline({
        date: '2025-04-03',
        period: 2,
        type: 'days',
        holidays: 'EP',
        format: 'iso'
    });

    assert.strictEqual(response.ok, true, 'Standalone module response should be successful');
    assert.strictEqual(response.input.date, '2025-04-03');
    assert.strictEqual(response.input.period, 2);
    assert.strictEqual(response.input.type, 'days');
    assert.strictEqual(response.input.holidays, 'EP');
    assert.strictEqual(response.result.finalEndDate, '2025-04-07T23:59:59.999Z');
    assert.strictEqual(response.result.finalDate, '2025-04-07');

    const existingResult = await calculatePeriod(new Date('2025-04-03T00:00:00Z'), 2, 'days');
    assert.strictEqual(response.result.finalEndDate, existingResult.finalEndDate.toISOString());

    const invalidResponse = await calculator.calculateDeadline({
        date: '2025-04-03',
        period: 2,
        type: 'fortnights'
    });
    assert.strictEqual(invalidResponse.ok, false, 'Standalone module should reject invalid period types');
    assert(invalidResponse.errors.some(error => error.includes('type must be one of')), 'Standalone module should explain invalid period type');
}

// Article 3(2) - working vs calendar days
async function testArticle32() {
    const workRes = await calculatePeriod(new Date('2025-04-03T00:00:00Z'), 5, 'working-days');
    assert(workRes.appliedRules.some(r => r.includes('Article 3(2)')), 'Article 3(2) not applied for working days');
    assert.strictEqual(iso(workRes.finalEndDate), '2025-04-10T23:59:59.999Z');

    const calRes = await calculatePeriod(new Date('2025-04-03T00:00:00Z'), 5, 'days');
    assert(calRes.appliedRules.some(r => r.includes('Article 3(2)')), 'Article 3(2) not applied for calendar days');
    assert.strictEqual(iso(calRes.finalEndDate), '2025-04-08T23:59:59.999Z');
}

// Article 3(3) and 3(4) - holidays/weekends and extension
async function testArticle33and34() {
    const holidayRes = await calculatePeriod(new Date('2025-04-30T00:00:00Z'), 1, 'days');
    assert(holidayRes.appliedRules.some(r => r.includes('Article 3(4)')), 'Article 3(4) not applied on holiday');
    assert.strictEqual(iso(holidayRes.finalEndDate), '2025-05-02T23:59:59.999Z');

    const weekendRes = await calculatePeriod(new Date('2025-04-04T00:00:00Z'), 1, 'days');
    assert(weekendRes.appliedRules.some(r => r.includes('Article 3(4)')), 'Article 3(4) not applied on weekend');
    assert.strictEqual(iso(weekendRes.finalEndDate), '2025-04-07T23:59:59.999Z');
}

// Every calendar must load, hold real dates filed under the right year, and cover the same years as its peers
async function testHolidayDataFiles() {
    const { AVAILABLE_HOLIDAY_SYSTEMS } = await import('./calculator.js');
    const files = fs.readdirSync(path.join(__dirname, 'holiday-data')).sort();
    assert.deepStrictEqual(files, AVAILABLE_HOLIDAY_SYSTEMS.map(code => `${code}.json`).sort());

    const memberStateYears = {};
    for (const file of files) {
        const years = JSON.parse(fs.readFileSync(path.join(__dirname, 'holiday-data', file), 'utf8'));
        for (const [year, dates] of Object.entries(years)) {
            assert(dates.length >= 5, `${file} ${year} has only ${dates.length} holidays`);
            assert.deepStrictEqual(dates, [...new Set(dates)].sort(), `${file} ${year} is unsorted or has duplicates`);
            for (const date of dates) {
                const parsed = new Date(`${date}T00:00:00Z`);
                assert(!isNaN(parsed) && parsed.toISOString().slice(0, 10) === date, `${file} ${year}: ${date} is not a date`);
                assert(date.startsWith(`${year}-`), `${file}: ${date} is filed under ${year}`);
            }
        }
        if (file !== 'EC.json' && file !== 'EP.json') memberStateYears[file] = Object.keys(years).join();
    }
    const expected = memberStateYears['AT.json'];
    for (const [file, years] of Object.entries(memberStateYears)) {
        assert.strictEqual(years, expected, `${file} covers ${years}, AT.json covers ${expected}`);
    }
}

// Article 3(5) - ensure two working days
async function testArticle35() {
    const christmasRes = await calculatePeriod(new Date('2024-12-24T00:00:00'), 2, 'days');
    assert(christmasRes.appliedRules.some(r => r.includes('Article 3(5)')), 'Article 3(5) not applied for Christmas period');
    assert.strictEqual(iso(christmasRes.finalEndDate), '2025-01-07T23:59:59.999Z');

    const mayRes = await calculatePeriod(new Date('2025-04-30T00:00:00'), 2, 'days');
    assert(mayRes.appliedRules.some(r => r.includes('Article 3(5)')), 'Article 3(5) not applied for May period');
    assert.strictEqual(iso(mayRes.finalEndDate), '2025-05-05T23:59:59.999Z');
}

// Article 3(4) and 3(5) together
async function testArticle34and35HolidayPeriod() {
    const startBefore = await calculatePeriod(new Date('2024-12-24T00:00:00'), 7, 'days');
    assert.strictEqual(iso(startBefore.finalEndDate), '2025-01-07T23:59:59.999Z');

    const startDuring = await calculatePeriod(new Date('2024-12-26T00:00:00'), 5, 'days');
    assert.strictEqual(iso(startDuring.finalEndDate), '2025-01-07T23:59:59.999Z');

    const startAfter = await calculatePeriod(new Date('2025-01-02T00:00:00'), 3, 'days');
    assert.strictEqual(iso(startAfter.finalEndDate), '2025-01-07T23:59:59.999Z');
}

// Test country-specific holidays affect calculations
async function testCountrySpecificHolidays() {
    // Test case 1: January 6 (Epiphany) - Holiday in Austria but not in Germany
    // Period ending on January 6, 2025 should be extended in Austria but not in Germany

    // Austria: January 6 is a holiday, so period should extend past Jan 6 holiday and then be extended by Article 3(5)
    await setHolidaySystem('AT');
    const austriaRes = await calculatePeriod(new Date('2025-01-03T00:00:00'), 3, 'days');
    // Jan 3 -> start Jan 4, period: Jan 4 (Sat), 5 (Sun), 6 (Mon, holiday) -> ends Jan 6 (holiday) -> extended to Jan 7 by Art 3(4) -> extended to Jan 8 by Art 3(5)
    assert(austriaRes.appliedRules.some(r => r.includes('Article 3(4)')), 'Article 3(4) should be applied in Austria for Jan 6 holiday');
    assert(austriaRes.appliedRules.some(r => r.includes('Article 3(5)')), 'Article 3(5) should be applied in Austria to ensure 2 working days');
    assert.strictEqual(iso(austriaRes.finalEndDate), '2025-01-08T23:59:59.999Z', 'Austria should extend to Jan 8 to ensure 2 working days');

    // Germany: January 6 is NOT a holiday, but period still needs to be extended by Article 3(5)
    await setHolidaySystem('DE');
    const germanyRes = await calculatePeriod(new Date('2025-01-03T00:00:00'), 3, 'days');
    // Jan 3 -> start Jan 4, period: Jan 4 (Sat), 5 (Sun), 6 (Mon, working day) -> only 1 working day -> extended to Jan 7 by Art 3(5)
    assert(!germanyRes.appliedRules.some(r => r.includes('Article 3(4)')), 'Article 3(4) should NOT be applied in Germany for Jan 6');
    assert(germanyRes.appliedRules.some(r => r.includes('Article 3(5)')), 'Article 3(5) should be applied in Germany to ensure 2 working days');
    assert.strictEqual(iso(germanyRes.finalEndDate), '2025-01-07T23:59:59.999Z', 'Germany should extend to Jan 7 to ensure 2 working days');
}

async function testCaseC17103WeeksCalculation() {
    // Test Case C-171/03: Periods expressed in weeks should end on the same day of week as event
    // According to the court decision, for periods expressed in weeks, months, or years,
    // Article 3(2)(c) takes precedence over Article 3(1)

    // Test: 3 weeks from Monday, April 7, 2025 should end on Monday, April 28, 2025
    const mondayResult = await calculatePeriod(new Date('2025-04-07T00:00:00Z'), 3, 'weeks');
    assert(mondayResult.appliedRules.some(r => r.includes('Case C-171/03')), 'Case C-171/03 rule should be applied');
    assert.strictEqual(iso(mondayResult.finalEndDate), '2025-04-28T23:59:59.999Z', 
        '3 weeks from Monday April 7 should end on Monday April 28');

    // Test: 2 weeks from Friday, January 10, 2025 should end on Friday, January 24, 2025
    const fridayResult = await calculatePeriod(new Date('2025-01-10T00:00:00Z'), 2, 'weeks');
    assert(fridayResult.appliedRules.some(r => r.includes('Case C-171/03')), 'Case C-171/03 rule should be applied');
    assert.strictEqual(iso(fridayResult.finalEndDate), '2025-01-24T23:59:59.999Z', 
        '2 weeks from Friday January 10 should end on Friday January 24');
}

async function testCaseC17103YearsCalculation() {
    // Test Case C-171/03: Periods expressed in years should end on same date as event

    // Test: 1 year from March 10, 2025 should end on March 10, 2026
    const yearResult = await calculatePeriod(new Date('2025-03-10T00:00:00Z'), 1, 'years');
    assert(yearResult.appliedRules.some(r => r.includes('Case C-171/03')), 'Case C-171/03 rule should be applied');
    assert.strictEqual(iso(yearResult.finalEndDate), '2026-03-10T23:59:59.999Z', 
        '1 year from March 10, 2025 should end on March 10, 2026');

    // Test leap year edge case: 1 year from February 29, 2024 should end on February 28, 2025
    const leapYearResult = await calculatePeriod(new Date('2024-02-29T00:00:00Z'), 1, 'years');
    assert(leapYearResult.appliedRules.some(r => r.includes('Case C-171/03')), 'Case C-171/03 rule should be applied');
    assert.strictEqual(iso(leapYearResult.finalEndDate), '2025-02-28T23:59:59.999Z', 
        '1 year from February 29, 2024 should end on February 28, 2025');
}

// Article 3(2)(c): if the target month lacks the day, the period ends on that month's last day
async function testMonthEndEdgeCases() {
    for (const [event, months, expected, why] of [
        ['2025-01-15', 2, '2025-03-17', 'same date, then Saturday 15 March extends to Monday'],
        ['2025-01-30', 1, '2025-02-28', 'last day of February'],
        ['2024-01-30', 1, '2024-02-29', 'last day of February in a leap year'],
        ['2025-02-28', 1, '2025-03-28', 'the last day of a month is not carried over'],
        ['2025-03-31', 1, '2025-04-30', '31-day to 30-day month'],
        ['2025-01-31', 2, '2025-03-31', 'a short month in between does not shorten the date'],
        ['2025-12-31', 1, '2026-02-02', 'year change, then Saturday 31 January extends to Monday']
    ]) {
        const result = await calculatePeriod(new Date(`${event}T00:00:00Z`), months, 'months');
        assert(result.appliedRules.some(r => r.includes('Case C-171/03')), 'Case C-171/03 rule should be applied');
        assert.strictEqual(iso(result.finalEndDate), `${expected}T23:59:59.999Z`, `${event} + ${months} months: ${why}`);
    }
}

// An unknown calendar code, such as one from a URL, falls back to the default
async function testHolidaySystemSanitization() {
    await setHolidaySystem('DE');
    assert.strictEqual(getHolidaySystem(), 'DE');

    for (const invalid of ['INVALID_SYSTEM', '', null, undefined]) {
        await setHolidaySystem('DE');
        await setHolidaySystem(invalid);
        assert.strictEqual(getHolidaySystem(), 'EP', `${invalid} should fall back to EP`);
    }
}

// Users must be told when a period runs into a year without holiday data
async function testMissingHolidayDataWarning() {
    const { calculateDeadline } = await import('./calculator.js');
    for (const system of ['DE', 'EP']) {
        await setHolidaySystem(system);
        for (const [date, missing] of [['2025-06-02', false], ['2099-06-02', true]]) {
            const warnings = [
                (await calculatePeriod(new Date(`${date}T00:00:00Z`), 10, 'days')).holidayDataWarning,
                (await calculateDeadline({ date, period: 10, type: 'days', holidays: system })).result.holidayDataWarning
            ];
            for (const warning of warnings) {
                if (missing) assert(warning?.includes('2099'), `${system} ${date} should warn about 2099`);
                else assert.strictEqual(warning, null, `${system} ${date} should not warn`);
            }
        }
    }
}

// Test retroactive calculations per Article 3(1)
async function testRetroactiveCalculations() {
    // Test the user's specific example: 7 days back from June 25, 2025
    // Expected: Skip June 25 (event day), start from June 24, count 7 days back
    // Days: 24, 23, 22, 21, 20, 19, 18 -> should end on June 18 at 00:00
    const userExample = await calculatePeriod(new Date('2025-06-25T12:00:00Z'), -7, 'days');
    assert.strictEqual(iso(userExample.finalEndDate), '2025-06-18T00:00:00.000Z', 
        '7 days back from June 25 should end on June 18 at 00:00');
    assert(userExample.appliedRules.some(r => r.includes('Article 3(1)')), 'Article 3(1) should be applied');

    // Test 1 day back: should skip event day and end on previous day at 00:00
    const oneDayBack = await calculatePeriod(new Date('2025-06-25T15:30:00Z'), -1, 'days');
    assert.strictEqual(iso(oneDayBack.finalEndDate), '2025-06-24T00:00:00.000Z', 
        '1 day back from June 25 should end on June 24 at 00:00');

    // Test 3 days back from Monday (should handle weekends correctly)
    const threeDaysBack = await calculatePeriod(new Date('2025-06-23T10:00:00Z'), -3, 'days'); // Monday
    assert.strictEqual(iso(threeDaysBack.finalEndDate), '2025-06-20T00:00:00.000Z', 
        '3 days back from Monday June 23 should end on Friday June 20 at 00:00');

    // Test retroactive hours calculation
    const hoursBack = await calculatePeriod(new Date('2025-06-25T14:30:00Z'), -5, 'hours');
    // Should skip the event hour (14:00), start from 14:00, go back 5 hours to 09:00
    assert.strictEqual(iso(hoursBack.finalEndDate), '2025-06-25T09:00:00.000Z', 
        '5 hours back from 14:30 should end at 09:00');
}

// Ensure date parsing preserves the selected calendar day across timezones
async function testLocalDateParsing() {
    const { spawnSync } = require('child_process');

    const child = spawnSync(process.execPath, [
        '-e',
        `
        const path = require('path');
        const { createEventDateTime } = require(path.join(process.cwd(), 'script.js'));
        const withTime = createEventDateTime('2025-12-31', '13:44');
        const withoutTime = createEventDateTime('2025-12-31');
        console.log([withTime.getFullYear(), withTime.getMonth() + 1, withTime.getDate()].join('-'));
        console.log([withoutTime.getFullYear(), withoutTime.getMonth() + 1, withoutTime.getDate()].join('-'));
        `
    ], {
        env: { ...process.env, TZ: 'America/Sao_Paulo' },
        cwd: __dirname
    });

    assert.strictEqual(child.status, 0, 'Timezone parsing check should exit successfully');
    const [withTime, withoutTime] = child.stdout.toString().trim().split('\n');

    assert.strictEqual(withTime, '2025-12-31', 'Date with time should preserve the selected day in another timezone');
    assert.strictEqual(withoutTime, '2025-12-31', 'Date without time should preserve the selected day in another timezone');
}

console.log('Running tests...');

const tests = [
    { name: 'Bounded calendar rendering and visible time jumps', fn: testBoundedCalendarRendering },
    { name: 'Standalone module', fn: testStandaloneModule },
    { name: 'Article 3(1)', fn: testArticle31 },
    { name: 'Article 3(2)', fn: testArticle32 },
    { name: 'Article 3(3) and 3(4)', fn: testArticle33and34 },
    { name: 'Holiday data files', fn: testHolidayDataFiles },
    { name: 'Article 3(5)', fn: testArticle35 },
    { name: 'Article 3(4) and 3(5) together', fn: testArticle34and35HolidayPeriod },
    { name: 'Country-specific holidays (Austria vs Germany)', fn: testCountrySpecificHolidays },
    { name: 'Case C-171/03: Weeks calculation', fn: testCaseC17103WeeksCalculation },
    { name: 'Case C-171/03: Years calculation', fn: testCaseC17103YearsCalculation },
    { name: 'Month-end edge cases (Article 3(2)(c))', fn: testMonthEndEdgeCases },
    { name: 'Unknown holiday system falls back to EP', fn: testHolidaySystemSanitization },
    { name: 'Missing holiday data warning', fn: testMissingHolidayDataWarning },
    { name: 'Retroactive calculations', fn: testRetroactiveCalculations },
    { name: 'Local date parsing preserves selected day', fn: testLocalDateParsing }
];

async function runTests() {
    const failures = [];

    for (const test of tests) {
        try {
            await test.fn();
            console.log(`✅ ${test.name} passed`);
        } catch (err) {
            console.log(`❌ ${test.name} failed: ${err.message}`);
            failures.push({ name: test.name, error: err.message });
        } finally {
            await setHolidaySystem('EP');
        }
    }

    if (failures.length === 0) {
        console.log('\n🎉 All tests passed!');
    } else {
        console.log(`\n💥 ${failures.length} test(s) failed:`);
        failures.forEach(failure => {
            console.log(`  - ${failure.name}: ${failure.error}`);
        });
        process.exit(1);
    }
}

runTests();
