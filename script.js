// String interpolation helper function
function interpolateString(template, params) {
    return template.replace(/\{(\w+)\}/g, (match, key) => {
        return params[key] !== undefined ? params[key] : match;
    });
}

// Load strings (will be available after DOM loads for browser, immediately for Node.js)
let appStrings;
if (typeof module !== 'undefined' && module.exports) {
    // Node.js environment
    appStrings = require('./strings.js');
} else if (typeof window !== 'undefined') {
    // Browser environment - will load after script.js loads
    document.addEventListener('DOMContentLoaded', function () {
        appStrings = window.strings;
    });
}

// Holiday data organized by country/institution is now loaded from per-system files
const HOLIDAY_DATA_DIRECTORY = 'holiday-data';
const AVAILABLE_HOLIDAY_SYSTEMS = [
    'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EC', 'EE', 'EL', 'EP', 'ES', 'FI', 'FR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK'
];
const DEFAULT_HOLIDAY_SYSTEM = 'EP';
const CURRENT_YEAR = new Date().getFullYear();

const holidayDataFiles = {};
const holidayDataFilePromises = {};
const availableYearsCache = {};
const holidayDataSetsBySystem = {};
const holidaySets = {};
const holidayLoadErrors = {};

/**
 * Detects whether the runtime is Node.js using CommonJS `module.exports`.
 * @returns {boolean} `true` if `module.exports` is available (Node.js/CommonJS), `false` otherwise.
 */
function isNodeEnvironment() {
    return typeof module !== 'undefined' && module.exports;
}

/**
 * Load and cache holiday JSON data for a given holiday system code.
 *
 * Attempts to load the system's JSON data from the filesystem in Node.js or via HTTP fetch in browsers.
 * On success the parsed data is stored in the module cache and availableYearsCache is updated; on failure
 * the function records a load error for the system and returns an empty object.
 *
 * @param {string} holidaySystem - Holiday system code (one of AVAILABLE_HOLIDAY_SYSTEMS).
 * @returns {Object} The parsed holiday data object keyed by year, or an empty object if the system is unsupported or loading failed.
 */
async function loadHolidayDataFile(holidaySystem) {
    if (!AVAILABLE_HOLIDAY_SYSTEMS.includes(holidaySystem)) {
        return {};
    }

    if (holidayDataFiles[holidaySystem]) {
        return holidayDataFiles[holidaySystem];
    }

    if (holidayDataFilePromises[holidaySystem]) {
        return holidayDataFilePromises[holidaySystem];
    }

    holidayDataFilePromises[holidaySystem] = (async () => {
        let data = {};

        try {
            if (isNodeEnvironment()) {
                const fs = require('fs').promises;
                const path = require('path');
                const filePath = path.join(__dirname, HOLIDAY_DATA_DIRECTORY, `${holidaySystem}.json`);
                const fileContents = await fs.readFile(filePath, 'utf8');
                data = JSON.parse(fileContents);
            } else if (typeof fetch !== 'undefined') {
                const response = await fetch(`${HOLIDAY_DATA_DIRECTORY}/${holidaySystem}.json`);
                if (!response.ok) {
                    throw new Error(`HTTP ${response.status}`);
                }
                data = await response.json();
            }
        } catch (error) {
            console.warn(`Error loading holiday data for ${holidaySystem}:`, error);
            holidayLoadErrors[holidaySystem] = true;
        }

        holidayDataFiles[holidaySystem] = data || {};
        availableYearsCache[holidaySystem] = Object.keys(holidayDataFiles[holidaySystem])
            .map(year => parseInt(year, 10))
            .filter(year => !isNaN(year))
            .sort((a, b) => a - b);

        delete holidayDataFilePromises[holidaySystem];
        return holidayDataFiles[holidaySystem];
    })();

    return holidayDataFilePromises[holidaySystem];
}

/**
 * Ensure holiday data for a specific system and calendar year is loaded into in-memory caches.
 *
 * Loads the system's holiday file if needed and populates internal caches (`holidayDataSetsBySystem`
 * and `holidaySets`) with the year's date strings. If the year is not present in the loaded data an
 * empty set is stored. The function is a no-op for unsupported systems, falsy `year` values, or when
 * the year's data is already cached.
 *
 * @param {string} holidaySystem - Holiday system code (one of AVAILABLE_HOLIDAY_SYSTEMS).
 * @param {number|string} year - Calendar year to ensure is loaded (e.g., 2025).
 */
async function ensureHolidayYearLoaded(holidaySystem, year) {
    if (!AVAILABLE_HOLIDAY_SYSTEMS.includes(holidaySystem) || !year) {
        return;
    }

    if (!holidayDataSetsBySystem[holidaySystem]) {
        holidayDataSetsBySystem[holidaySystem] = {};
    }

    if (holidayDataSetsBySystem[holidaySystem][year]) {
        return;
    }

    const data = await loadHolidayDataFile(holidaySystem);
    const yearDates = data[String(year)];

    if (Array.isArray(yearDates)) {
        holidayDataSetsBySystem[holidaySystem][year] = new Set(yearDates);

        if (!holidaySets[holidaySystem]) {
            holidaySets[holidaySystem] = new Set();
        }

        yearDates.forEach(dateStr => holidaySets[holidaySystem].add(dateStr));
    } else {
        holidayDataSetsBySystem[holidaySystem][year] = new Set();
    }
}

/**
 * Ensure holiday data for each specified year of a holiday system is loaded into memory.
 *
 * @param {string} holidaySystem - Holiday system identifier (one of AVAILABLE_HOLIDAY_SYSTEMS).
 * @param {number[]} years - Array of calendar years to load.
 */
async function ensureHolidayYearsLoaded(holidaySystem, years) {
    await Promise.all(years.map(year => ensureHolidayYearLoaded(holidaySystem, year)));
}

/**
 * Get holiday date strings for a given holiday system and calendar year.
 *
 * @param {string} holidaySystem - Holiday system code (one of AVAILABLE_HOLIDAY_SYSTEMS).
 * @param {number} year - Calendar year to retrieve holidays for.
 * @returns {string[]} An array of date strings in `YYYY-MM-DD` format for the requested year; an empty array if no data is available.
 */
async function getHolidayDatesForYear(holidaySystem, year) {
    const data = await loadHolidayDataFile(holidaySystem);
    const yearDates = data[String(year)];
    return Array.isArray(yearDates) ? yearDates : [];
}

/**
 * Ensures holiday data for the default holiday system and current year is loaded and returns the system's holiday set.
 * @returns {Set<string>} The set of holiday date strings (formatted as `YYYY-MM-DD`) for the default holiday system, or an empty Set if no data is available.
 */
async function getDefaultHolidaySet() {
    await ensureHolidayYearLoaded(DEFAULT_HOLIDAY_SYSTEM, CURRENT_YEAR);
    return holidaySets[DEFAULT_HOLIDAY_SYSTEM] || new Set();
}

const holidayData = new Proxy({}, {
    get(_target, system) {
        if (typeof system !== 'string') return undefined;
        const cached = holidayDataFiles[system];
        if (!cached) return [];
        return Object.values(cached || {}).flat();
    },
    ownKeys() {
        return AVAILABLE_HOLIDAY_SYSTEMS;
    },
    getOwnPropertyDescriptor() {
        return { enumerable: true, configurable: true };
    }
});

/**
 * Obtain the set of holiday date strings for a holiday system for the current year.
 * @param {string} holidaySystem - Holiday system code (one of AVAILABLE_HOLIDAY_SYSTEMS); if not recognized, the default system is used.
 * @returns {Set<string>} A set of holiday dates formatted as `YYYY-MM-DD` for the current year; an empty set if no data is available.
 */
async function getHolidaySet(holidaySystem) {
    const targetSystem = AVAILABLE_HOLIDAY_SYSTEMS.includes(holidaySystem) ? holidaySystem : DEFAULT_HOLIDAY_SYSTEM;
    if (!holidaySets[targetSystem]) {
        await ensureHolidayYearLoaded(targetSystem, CURRENT_YEAR);
    }
    if (!holidaySets[targetSystem]) {
        holidaySets[targetSystem] = new Set();
    }
    return holidaySets[targetSystem];
}

/**
 * Retrieve the cached set of holiday date strings for a holiday system.
 * @param {string} holidaySystem - Holiday system code (e.g., 'EP'). If the code is not in AVAILABLE_HOLIDAY_SYSTEMS, the default system is used.
 * @returns {Set<string>} A Set of holiday dates formatted as `YYYY-MM-DD` for the resolved system, or an empty Set if no cached data exists.
 */
function getHolidaySetSync(holidaySystem) {
    const targetSystem = AVAILABLE_HOLIDAY_SYSTEMS.includes(holidaySystem) ? holidaySystem : DEFAULT_HOLIDAY_SYSTEM;
    return holidaySets[targetSystem] || new Set();
}

/**
 * Determine whether a given Date falls on a holiday for the specified holiday system.
 * @param {Date} date - The date to check.
 * @param {string} [holidaySystem=selectedHolidaySystem] - Holiday system code to use (e.g., 'EP'); defaults to the currently selected system.
 * @returns {boolean} `true` if the date is listed as a holiday for the holiday system, `false` otherwise (also `false` for invalid dates).
 */
function isHolidaySync(date, holidaySystem = selectedHolidaySystem) {
    if (isNaN(date.getTime())) return false;
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const dateString = `${year}-${month}-${day}`;
    const set = getHolidaySetSync(holidaySystem);
    return set.has(dateString);
}

/**
 * Determine whether a given date is a working day (not a weekend and not a holiday).
 * @param {Date} date - The date to check.
 * @returns {boolean} `true` if the date is a working day (not a weekend and not a holiday), `false` otherwise.
 */
function isWorkingDaySync(date) {
    return !isWeekend(date) && !isHolidaySync(date);
}

/**
 * Produce a list of calendar years spanning the inclusive range between two dates.
 *
 * @param {Date} startDate - Starting date of the range; its year is the first element.
 * @param {Date} endDate - Ending date of the range; its year is the last element.
 * @returns {number[]} An array of year numbers from startDate.getFullYear() to endDate.getFullYear(), inclusive. Returns an empty array if endDate is earlier than startDate.
 */
function getYearsInRange(startDate, endDate) {
    checkCalendarSpan(startDate, endDate);
    const years = [];
    const startYear = startDate.getFullYear();
    const endYear = endDate.getFullYear();
    for (let y = startYear; y <= endYear; y++) {
        years.push(y);
    }
    return years;
}

// Default holiday system and date format
let selectedHolidaySystem = DEFAULT_HOLIDAY_SYSTEM;
let dateFormat = 'dmy-text';

/**
 * Validate and normalize a holiday system identifier.
 * @param {string} value - Candidate holiday system code (e.g., "EP", "DE").
 * @returns {string} The original `value` if it is one of AVAILABLE_HOLIDAY_SYSTEMS, otherwise `DEFAULT_HOLIDAY_SYSTEM`.
 */
function sanitizeHolidaySystem(value) {
    return AVAILABLE_HOLIDAY_SYSTEMS.includes(value) ? value : DEFAULT_HOLIDAY_SYSTEM;
}

// Sanitize date format from allowed list
function sanitizeDateFormat(value) {
    const allowedFormats = ['mdy-slash', 'dmy-slash', 'iso', 'long', 'dmy', 'dmy-text'];
    return allowedFormats.includes(value) ? value : 'dmy-text';
}

function getCookie(name) {
    if (typeof document === 'undefined') return null;
    const value = `; ${document.cookie}`;
    const parts = value.split(`; ${name}=`);
    if (parts.length === 2) {
        const raw = parts.pop().split(';').shift();
        return decodeURIComponent(raw);
    }
    return null;
}

function setCookie(name, value, days) {
    if (typeof document === 'undefined') return;
    const date = new Date();
    date.setTime(date.getTime() + days * 24 * 60 * 60 * 1000);
    const encoded = encodeURIComponent(value);
    document.cookie =
        `${name}=${encoded}; expires=${date.toUTCString()}; path=/; Secure; SameSite=Lax`;
}

if (typeof document !== 'undefined') {
    // First check URL parameters, then fall back to cookies
    const urlParams = new URLSearchParams(window.location.search);

    // Load date format from URL or cookie
    const urlDateFormat = urlParams.get('format');
    if (urlDateFormat) {
        dateFormat = sanitizeDateFormat(urlDateFormat);
    } else {
        const savedDateFormat = getCookie('dateFormat');
        if (savedDateFormat) {
            // Handle legacy format codes
            if (savedDateFormat === 'dmy') {
                dateFormat = 'dmy-text';
            } else if (savedDateFormat === 'mdy') {
                dateFormat = 'mdy-slash';
            } else {
                dateFormat = sanitizeDateFormat(savedDateFormat);
            }
        }
    }

    // Load holiday system from URL or cookie
    const urlHolidaySystem = urlParams.get('holidays');
    if (urlHolidaySystem) {
        selectedHolidaySystem = sanitizeHolidaySystem(urlHolidaySystem);
    } else {
        const savedHolidaySystem = getCookie('holidaySystem');
        if (savedHolidaySystem) {
            selectedHolidaySystem = sanitizeHolidaySystem(savedHolidaySystem);
        }
    }
}

/**
 * Determine whether a given Date falls on a configured holiday.
 * @param {Date} date - The date to check; invalid Date objects are treated as not holidays.
 * @returns {boolean} `true` if the date is listed as a holiday for the currently selected holiday system, `false` otherwise.
 */
async function isHoliday(date) {
    // Check if the date is valid before trying to convert it
    if (isNaN(date.getTime())) {
        return false; // Invalid date is not a holiday
    }

    // Format the date as YYYY-MM-DD for comparison with the holidays array
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const dateString = `${year}-${month}-${day}`;

    await ensureHolidayYearLoaded(selectedHolidaySystem, year);
    const holidaySet = await getHolidaySet(selectedHolidaySystem);
    return holidaySet.has(dateString);
}

/**
 * Determine whether a given date falls on a weekend.
 * @param {Date} date - The date to check.
 * @returns {boolean} `true` if the date is Saturday or Sunday, `false` otherwise.
 */
function isWeekend(date) {
    const day = date.getDay();
    return day === 0 || day === 6; // 0 is Sunday, 6 is Saturday
}

/**
 * Determine whether a given date is a working day (not a weekend and not a holiday).
 * @param {Date} date - The date to evaluate.
 * @returns {boolean} `true` if the date is a working day, `false` otherwise.
 */
async function isWorkingDay(date) {
    if (isWeekend(date)) return false;
    return !(await isHoliday(date));
}

// Keep these guards identical in the browser and standalone engines.
const MAX_WORKING_DAYS = 10000;
const MAX_WORKING_DAY_ITERATIONS = 50000;

function createWorkingDayGuard(periodValue) {
    if (!Number.isSafeInteger(periodValue) || periodValue === 0 || Math.abs(periodValue) > MAX_WORKING_DAYS) {
        throw new RangeError(`Working-day period must be a non-zero safe integer between -${MAX_WORKING_DAYS} and ${MAX_WORKING_DAYS}.`);
    }
    let iterations = 0;
    function check(date) {
        if (!(date instanceof Date) || !Number.isFinite(date.getTime())) {
            throw new RangeError('Working-day calculation exceeded the supported date range.');
        }
    }
    return {
        check,
        visit(date) {
            check(date);
            if (++iterations > MAX_WORKING_DAY_ITERATIONS) {
                throw new RangeError('Working-day calculation exceeded the calendar iteration limit.');
            }
        },
        advance(date, direction) {
            check(date);
            const previousTime = date.getTime();
            date.setDate(date.getDate() + direction);
            check(date);
            if ((date.getTime() - previousTime) * direction <= 0) {
                throw new RangeError('Working-day calculation could not advance the date.');
            }
        },
        decrement(remainingDays) {
            const next = remainingDays - 1;
            if (!Number.isSafeInteger(next) || next < 0 || next >= remainingDays) {
                throw new RangeError('Working-day calculation could not decrease the counter.');
            }
            return next;
        }
    };
}

// Bound calendar distance before daily walks or holiday-year allocation.
const MAX_CALENDAR_SPAN_DAYS = 50000;
const MAX_CALENDAR_ITERATIONS = 50000;

function calendarDayNumber(date) {
    if (!(date instanceof Date) || !Number.isFinite(date.getTime())) {
        throw new RangeError('Calculation exceeded the supported date range.');
    }
    // Compare local calendar days, independently of DST and years 0–99.
    const day = new Date(0);
    day.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
    if (!Number.isFinite(day.getTime())) {
        throw new RangeError('Calculation exceeded the supported date range.');
    }
    return day.getTime() / 86400000;
}

function checkCalendarSpan(startDate, endDate) {
    if (Math.abs(calendarDayNumber(endDate) - calendarDayNumber(startDate)) > MAX_CALENDAR_SPAN_DAYS) {
        throw new RangeError(`Calculation span must not exceed ${MAX_CALENDAR_SPAN_DAYS} calendar days.`);
    }
}

function createCalendarGuard(eventDateTime, periodValue) {
    if (!Number.isSafeInteger(periodValue) || periodValue === 0) {
        throw new RangeError('Period must be a non-zero safe integer.');
    }
    let iterations = 0;
    function check(date) {
        checkCalendarSpan(eventDateTime, date);
    }
    check(eventDateTime);
    return {
        check,
        visit(date) {
            check(date);
            if (++iterations > MAX_CALENDAR_ITERATIONS) {
                throw new RangeError('Calculation exceeded the calendar iteration limit.');
            }
        },
        advance(date, direction) {
            check(date);
            const previousTime = date.getTime();
            date.setDate(date.getDate() + direction);
            // The counting loop may advance once past its inclusive endpoint.
            // Validate that sentinel here; visits and returned dates enforce the span.
            calendarDayNumber(date);
            if ((date.getTime() - previousTime) * direction <= 0) {
                throw new RangeError('Calculation could not advance the date.');
            }
        }
    };
}

function advanceCalculationDate(date, direction, guard) {
    if (guard) guard.advance(date, direction);
    else date.setDate(date.getDate() + direction);
}

/**
 * Finds the next calendar date after the given date that is a working day.
 * @param {Date} date - The starting date; the search begins from the following calendar day.
 * @returns {Promise<Date>} The next date that is a working day.
 */
async function findNextWorkingDay(date, guard) {
    let nextDay = new Date(date);
    advanceCalculationDate(nextDay, 1, guard);
    while (true) {
        guard?.visit(nextDay);
        if (await isWorkingDay(nextDay)) break;
        advanceCalculationDate(nextDay, 1, guard);
    }
    return nextDay;
}

function formatDate(date) {
    switch (dateFormat) {
        case 'mdy-slash':
            return `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}/${date.getFullYear()}`;
        case 'dmy-slash':
            return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
        case 'iso':
            return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
        case 'long':
            return date.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });
        case 'dmy':
        case 'dmy-text':
        default:
            return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    }
}

function formatDateTime(date) {
    const timeStr = date.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    });
    const dateStr = formatDate(date);
    return dateFormat === 'iso' ? `${dateStr} ${timeStr}` : `${dateStr}, ${timeStr}`;
}

/**
 * Parse a YYYY-MM-DD input string into a local Date without timezone shifting.
 * @param {string} dateString - The date string from the input element.
 * @returns {Date|null} A Date at local midnight for the provided day, or null if parsing fails.
 */
function parseLocalDate(dateString) {
    if (!dateString) return null;

    const [year, month, day] = dateString.split('-').map(part => parseInt(part, 10));
    if ([year, month, day].some(value => Number.isNaN(value))) {
        return null;
    }

    const date = new Date(year, month - 1, day);
    date.setHours(0, 0, 0, 0);
    return date;
}

/**
 * Build a Date from the form inputs, preserving the local calendar day regardless of timezone.
 * @param {string} dateString - The date string from the input element.
 * @param {string} [timeString] - Optional HH:MM string from the time input.
 * @returns {Date|null} A Date representing the local date/time selection, or null if parsing fails.
 */
function createEventDateTime(dateString, timeString) {
    const date = parseLocalDate(dateString);
    if (!date) return null;

    if (timeString) {
        const [hours, minutes] = timeString.split(':').map(part => parseInt(part, 10));
        if ([hours, minutes].some(value => Number.isNaN(value))) {
            return null;
        }
        date.setHours(hours, minutes, 0, 0);
    }

    return date;
}

/**
 * Update the visible preview of the selected event date.
 *
 * Reads the value of the input element with id "eventDate" and sets the textContent
 * of the element with id "eventDateFormatted" to the formatted date; clears the preview
 * when the input is empty or the value is not a valid date.
 */
function updateEventDateDisplay() {
    const input = document.getElementById('eventDate');
    const preview = document.getElementById('eventDateFormatted');
    if (!input || !preview || !input.value) {
        if (preview) preview.textContent = '';
        return;
    }
    const date = parseLocalDate(input.value);
    if (date) {
        preview.textContent = formatDate(date);
    } else {
        preview.textContent = '';
    }
}

/**
 * Calculate period start and end dates for a given event according to Articles 3(1)–3(5) rules, including working-day and holiday adjustments.
 *
 * The function applies Article 3(1) (skip event hour/day), Article 3(2) (period length by hours/days/working-days/weeks/months/years with overflow rules), Article 3(4) (extend to next working day when appropriate) and Article 3(5) (ensure at least two working days) and returns a structured result describing the computed period, applied legal rules, explanations, and any holiday-data coverage warning.
 *
 * @param {Date} eventDateTime - The event date/time from which the period runs (Date object).
 * @param {number} periodValue - Signed integer length of the period; negative values indicate retroactive periods.
 * @param {string} periodType - Unit of the period. One of: 'hours', 'working-days', 'days', 'weeks', 'months', 'years'.
 * @returns {Object} An object describing the calculation:
 *   - {Date} eventDate - Normalized copy of the provided event date/time.
 *   - {Date|null} startDate - Computed start date/time after applying Article 3(1).
 *   - {Date|null} initialEndDate - End date/time after applying Article 3(2) (before extensions).
 *   - {Date|null} finalEndDate - Final end date/time after applying Article 3(4) and Article 3(5) adjustments.
 *   - {string[]} appliedRules - Array of applied rule identifiers or localized rule strings.
 *   - {string[]} explanation - Array of human-readable explanation strings (localized when available).
 *   - {number} workingDaysCount - Number of working days counted in the original period (before any extension).
 *   - {string|null} holidayDataWarning - Human-readable warning when holiday data coverage for the period is incomplete, or `null` when coverage is complete.
 */
async function calculatePeriod(eventDateTime, periodValue, periodType) {
    const calculationGuard = periodType === 'working-days'
        ? createWorkingDayGuard(periodValue)
        : createCalendarGuard(eventDateTime, periodValue);
    calculationGuard?.check(eventDateTime);

    const result = {
        eventDate: new Date(eventDateTime),
        startDate: null,
        initialEndDate: null,
        finalEndDate: null,
        appliedRules: [],
        explanation: [],
        workingDaysCount: 0,
        holidayDataWarning: null
    };

    const isRetroactive = periodValue < 0;
    const absolutePeriodValue = Math.abs(periodValue);

    // Ensure current year data for the selected system is available before calculations
    await ensureHolidayYearLoaded(selectedHolidaySystem, result.eventDate.getFullYear());

    // Step 1: Apply Article 3(1) - Skip the event hour/day (except for weeks, months, years per Case C-171/03)
    let startDate = new Date(eventDateTime);

    if (periodType === 'hours') {
        startDate.setMinutes(0, 0, 0);
        if (isRetroactive) {
            startDate.setHours(startDate.getHours() - 1);
            startDate.setMinutes(59, 59, 999); // Start from end of previous hour
            const rule = appStrings?.appliedRules?.article31HourSkippedRetroactive || 'Article 3(1) applied';
            result.appliedRules.push(rule);
            const explanation = appStrings?.articles?.article31HoursRetroactive || 'Article 3(1) explanation';
            result.explanation.push(interpolateString(explanation, { eventHour: eventDateTime.getHours(), startHour: startDate.getHours() }));
        } else {
            startDate.setHours(startDate.getHours() + 1);
            const rule = appStrings?.appliedRules?.article31HourSkipped || 'Article 3(1) applied';
            result.appliedRules.push(rule);
            const explanation = appStrings?.articles?.article31Hours || 'Article 3(1) explanation';
            result.explanation.push(interpolateString(explanation, { eventHour: eventDateTime.getHours(), startHour: startDate.getHours() }));
        }
    } else if (periodType === 'weeks' || periodType === 'months' || periodType === 'years') {
        // Per Case C-171/03, for periods expressed in weeks, months, or years, 
        // Article 3(2)(c) takes precedence and the period runs from the event day itself
        startDate.setHours(0, 0, 0, 0);
        const caseRule = appStrings?.appliedRules?.caseC17103Precedence || 'Case C-171/03 applied';
        result.appliedRules.push(caseRule);
        const caseExplanation = appStrings?.articles?.caseC17103 || 'Case C-171/03 explanation';
        result.explanation.push(interpolateString(caseExplanation, { eventDate: formatDate(startDate) }));
    } else {
        if (isRetroactive) {
            // For retroactive calculations, skip the event day by starting from the previous day
            advanceCalculationDate(startDate, -1, calculationGuard);
            startDate.setHours(23, 59, 59, 999); // Start from end of previous day
            const rule = appStrings?.appliedRules?.article31DaySkippedRetroactive || 'Article 3(1) applied';
            result.appliedRules.push(rule);
            const explanation = appStrings?.articles?.article31DaysRetroactive || 'Article 3(1) explanation';
            result.explanation.push(interpolateString(explanation, { eventDate: formatDate(eventDateTime), startDate: formatDate(startDate) }));
        } else {
            advanceCalculationDate(startDate, 1, calculationGuard);
            startDate.setHours(0, 0, 0, 0);
            const rule = appStrings?.appliedRules?.article31DaySkipped || 'Article 3(1) applied';
            result.appliedRules.push(rule);
            const explanation = appStrings?.articles?.article31Days || 'Article 3(1) explanation';
            result.explanation.push(interpolateString(explanation, { eventDate: formatDate(eventDateTime), startDate: formatDate(startDate) }));
        }
    }

    // Store the actual start date after applying Article 3(1)
    calculationGuard?.check(startDate);
    result.startDate = new Date(startDate);

    // Step 2: Apply Article 3(2) - Calculate the period
    let endDate = new Date(startDate);

    if (periodType === 'hours') {
        if (isRetroactive) {
            endDate.setHours(endDate.getHours() - absolutePeriodValue + 1);
            endDate.setMinutes(0, 0, 0);
        } else {
            endDate.setHours(endDate.getHours() + absolutePeriodValue - 1);
            endDate.setMinutes(59, 59, 999);
        }
        const hourRule = appStrings?.appliedRules?.article32Hours || 'Article 3(2)(a) applied';
        result.appliedRules.push(interpolateString(hourRule, {
            periodValue: absolutePeriodValue,
            retroactive: isRetroactive ? 'retroactive ' : ''
        }));
    } else if (periodType === 'working-days') {
        let remainingDays = absolutePeriodValue;
        let currentDate = new Date(startDate);

        if (isRetroactive) {
            while (remainingDays > 0) {
                calculationGuard.visit(currentDate);
                advanceCalculationDate(currentDate, -1, calculationGuard);
                if (await isWorkingDay(currentDate)) {
                    remainingDays = calculationGuard.decrement(remainingDays);
                }
            }
            endDate = new Date(currentDate);
            endDate.setHours(0, 0, 0, 0);
        } else {
            while (remainingDays > 0) {
                calculationGuard.visit(currentDate);
                if (await isWorkingDay(currentDate)) {
                    remainingDays = calculationGuard.decrement(remainingDays);
                }
                if (remainingDays > 0) {
                    advanceCalculationDate(currentDate, 1, calculationGuard);
                }
            }
            endDate = new Date(currentDate);
            endDate.setHours(23, 59, 59, 999);
        }
        const workingDaysRule = appStrings?.appliedRules?.article32WorkingDays || 'Article 3(2)(b) applied';
        result.appliedRules.push(interpolateString(workingDaysRule, {
            periodValue: absolutePeriodValue,
            retroactive: isRetroactive ? 'retroactive ' : ''
        }));
    } else if (periodType === 'days') {
        if (isRetroactive) {
            endDate.setDate(endDate.getDate() - absolutePeriodValue + 1);
            endDate.setHours(0, 0, 0, 0);
        } else {
            endDate.setDate(endDate.getDate() + absolutePeriodValue - 1);
            endDate.setHours(23, 59, 59, 999);
        }
        const calendarDaysRule = appStrings?.appliedRules?.article32CalendarDays || 'Article 3(2)(b) applied';
        result.appliedRules.push(interpolateString(calendarDaysRule, {
            periodValue: absolutePeriodValue,
            retroactive: isRetroactive ? 'retroactive ' : ''
        }));
    } else if (periodType === 'weeks') {
        if (isRetroactive) {
            endDate.setDate(endDate.getDate() - (absolutePeriodValue * 7));
            endDate.setHours(0, 0, 0, 0);
        } else {
            endDate.setDate(endDate.getDate() + (absolutePeriodValue * 7));
            endDate.setHours(23, 59, 59, 999);
        }
        const weeksRule = appStrings?.appliedRules?.article32Weeks || 'Article 3(2)(c) applied';
        result.appliedRules.push(interpolateString(weeksRule, {
            periodValue: absolutePeriodValue,
            retroactive: isRetroactive ? 'retroactive ' : ''
        }));
    } else if (periodType === 'months') {
        if (isRetroactive) {
            // For retroactive calculation, subtract months and handle overflow
            const originalDay = endDate.getDate();
            endDate.setMonth(endDate.getMonth() - absolutePeriodValue);

            // If the original day doesn't exist in the target month, JavaScript will overflow
            // We need to adjust to the last day of the intended month according to Article 3(2)(c)
            const targetMonth = endDate.getMonth();
            if (endDate.getDate() !== originalDay) {
                // Overflow occurred, set to last day of target month
                endDate.setDate(0); // This sets to last day of previous month (which is our target month)
            }
            endDate.setHours(0, 0, 0, 0);
        } else {
            // For forward calculation, add months and handle overflow according to Article 3(2)(c)
            const originalDay = endDate.getDate();
            const targetMonth = (endDate.getMonth() + absolutePeriodValue) % 12;
            const targetYear = endDate.getFullYear() + Math.floor((endDate.getMonth() + absolutePeriodValue) / 12);

            endDate.setMonth(endDate.getMonth() + absolutePeriodValue);

            // Check if overflow occurred (JavaScript automatically rolls to next month if day doesn't exist)
            if (endDate.getMonth() !== targetMonth || endDate.getFullYear() !== targetYear) {
                // Overflow occurred - set to last day of intended target month per Article 3(2)(c)
                endDate.setFullYear(targetYear);
                endDate.setMonth(targetMonth + 1, 0); // Set to last day of target month
            }

            // Article 3(2)(c): Period ends on the same date as the day from which it runs
            // The end date is the target date itself (already correctly calculated)
            endDate.setHours(23, 59, 59, 999);
        }
        const monthsRule = appStrings?.appliedRules?.article32Months || 'Article 3(2)(c) applied';
        result.appliedRules.push(interpolateString(monthsRule, {
            periodValue: absolutePeriodValue,
            retroactive: isRetroactive ? 'retroactive ' : ''
        }));
    } else if (periodType === 'years') {
        if (isRetroactive) {
            // For retroactive calculation, subtract years and handle overflow (e.g., Feb 29 in non-leap year)
            const originalDay = endDate.getDate();
            const originalMonth = endDate.getMonth();
            endDate.setFullYear(endDate.getFullYear() - absolutePeriodValue);

            // If the original day doesn't exist in the target year (e.g., Feb 29 in non-leap year)
            if (endDate.getDate() !== originalDay || endDate.getMonth() !== originalMonth) {
                // Overflow occurred, set to last day of intended month per Article 3(2)(c)
                endDate.setMonth(originalMonth + 1, 0); // Set to last day of target month
            }
            endDate.setHours(0, 0, 0, 0);
        } else {
            // For forward calculation, add years and handle overflow according to Article 3(2)(c)
            const originalDay = endDate.getDate();
            const originalMonth = endDate.getMonth();
            endDate.setFullYear(endDate.getFullYear() + absolutePeriodValue);

            // Check if overflow occurred (e.g., Feb 29 to non-leap year)
            if (endDate.getDate() !== originalDay || endDate.getMonth() !== originalMonth) {
                // Overflow occurred - set to last day of intended month in target year per Article 3(2)(c)
                endDate.setMonth(originalMonth + 1, 0); // Set to last day of target month
            }

            // Article 3(2)(c): Period ends on the same date as the day from which it runs
            // The end date is the target date itself (already correctly calculated)
            endDate.setHours(23, 59, 59, 999);
        }
        const yearsRule = appStrings?.appliedRules?.article32Years || 'Article 3(2)(c) applied';
        result.appliedRules.push(interpolateString(yearsRule, {
            periodValue: absolutePeriodValue,
            retroactive: isRetroactive ? 'retroactive ' : ''
        }));
    }

    calculationGuard?.check(endDate);
    result.initialEndDate = new Date(endDate);

    // Step 3: Apply Article 3(4) - Extend to next working day if needed
    if (periodType !== 'hours' && !isRetroactive && !(await isWorkingDay(endDate))) {
        const nextWorkDay = await findNextWorkingDay(endDate, calculationGuard);
        nextWorkDay.setHours(23, 59, 59, 999);
        endDate = nextWorkDay;
        const article34Rule = appStrings?.appliedRules?.article34Extension || 'Article 3(4) applied';
        const article34Details = appStrings?.appliedRules?.article34ExtensionDetails || 'Extension details';
        result.appliedRules.push(
            article34Rule,
            interpolateString(article34Details, {
                previousDate: formatDateTime(result.initialEndDate),
                extendedDate: formatDateTime(endDate)
            })
        );
    }

    // Step 4: Apply Article 3(5) - Ensure at least two working days
    if (periodType !== 'hours' && absolutePeriodValue >= 2) {
        // Count working days in the period
        let workingDays = 0;
        let currentDate = new Date(startDate);
        currentDate.setHours(0, 0, 0, 0);
        const endDateCopy = new Date(endDate);
        endDateCopy.setHours(23, 59, 59, 999);

        // Log the period for debugging
        console.log(`Checking working days from ${formatDate(currentDate)} to ${formatDate(endDateCopy)}`);

        // First, count working days in the original period
        while (currentDate <= endDateCopy) {
            calculationGuard?.visit(currentDate);
            if (await isWorkingDay(currentDate)) {
                workingDays++;
                console.log(`Found working day: ${formatDate(currentDate)}`);
            }
            advanceCalculationDate(currentDate, 1, calculationGuard);
        }

        result.workingDaysCount = workingDays;
        console.log(`Total working days found: ${workingDays}`);

        if (workingDays < 2) {
            if (isRetroactive) {
                // For retroactive periods, extend backward
                let prevWorkDay = new Date(startDate);
                prevWorkDay.setHours(0, 0, 0, 0);

                // Find the previous working day
                while (true) {
                    calculationGuard?.visit(prevWorkDay);
                    if (await isWorkingDay(prevWorkDay)) break;
                    advanceCalculationDate(prevWorkDay, -1, calculationGuard);
                }

                // Count working days in the backward extended period
                currentDate = new Date(prevWorkDay);
                currentDate.setHours(0, 0, 0, 0);
                workingDays = 0;

                while (currentDate <= endDateCopy) {
                    calculationGuard?.visit(currentDate);
                    if (await isWorkingDay(currentDate)) {
                        workingDays++;
                        console.log(`Found working day in backward extended period: ${formatDate(currentDate)}`);
                    }
                    advanceCalculationDate(currentDate, 1, calculationGuard);
                }

                console.log(`Total working days in backward extended period: ${workingDays}`);

                if (workingDays >= 2) {
                    startDate = prevWorkDay;
                    const article35Rule = appStrings?.appliedRules?.article35Extension || 'Article 3(5) applied';
                    const article35Details = appStrings?.appliedRules?.article35ExtensionDetails || 'Extension details';
                    result.appliedRules.push(
                        interpolateString(article35Rule, { direction: 'backward' }),
                        interpolateString(article35Details, {
                            startOrEnd: 'start',
                            originalDate: formatDateTime(result.initialEndDate),
                            extendedDate: formatDate(startDate)
                        })
                    );
                    const article35Explanation = appStrings?.articles?.article35Extension || 'Article 3(5) explanation';
                    result.explanation.push(interpolateString(article35Explanation, {
                        workingDaysCount: result.workingDaysCount,
                        plural: result.workingDaysCount === 1 ? '' : 's',
                        direction: 'backward',
                        extendedDate: formatDate(startDate)
                    }));
                }
            } else {
                // For forward periods, extend forward to include at least two working days total
                let nextWorkDay = await findNextWorkingDay(endDateCopy, calculationGuard);
                nextWorkDay.setHours(23, 59, 59, 999);

                // We already found one working day, so we need to find at least one more
                // If we didn't find any working days in the original period, extend until we find two
                let requiredAdditionalWorkingDays = 2 - workingDays;
                let foundAdditionalWorkingDays = 0;
                let currentWorkDay = new Date(nextWorkDay);

                while (foundAdditionalWorkingDays < requiredAdditionalWorkingDays) {
                    calculationGuard?.visit(currentWorkDay);
                    if (await isWorkingDay(currentWorkDay)) {
                        foundAdditionalWorkingDays++;
                        console.log(`Found additional working day: ${formatDate(currentWorkDay)}`);
                    }

                    if (foundAdditionalWorkingDays < requiredAdditionalWorkingDays) {
                        advanceCalculationDate(currentWorkDay, 1, calculationGuard);
                    }
                }

                endDate = new Date(currentWorkDay);
                endDate.setHours(23, 59, 59, 999);

                const article35Rule = appStrings?.appliedRules?.article35Extension || 'Article 3(5) applied';
                const article35Details = appStrings?.appliedRules?.article35ExtensionDetails || 'Extension details';
                result.appliedRules.push(
                    interpolateString(article35Rule, { direction: 'forward' }),
                    interpolateString(article35Details, {
                        startOrEnd: 'end',
                        originalDate: formatDateTime(result.initialEndDate),
                        extendedDate: formatDateTime(endDate)
                    })
                );
                const article35Explanation = appStrings?.articles?.article35Extension || 'Article 3(5) explanation';
                result.explanation.push(interpolateString(article35Explanation, {
                    workingDaysCount: result.workingDaysCount,
                    plural: result.workingDaysCount === 1 ? '' : 's',
                    direction: 'forward',
                    extendedDate: formatDate(endDate)
                }));
            }
        }
    }

    calculationGuard?.check(startDate);
    calculationGuard?.check(endDate);
    result.finalEndDate = endDate;

    // Check holiday data coverage for the calculated period
    const periodStart = new Date(Math.min(result.startDate, result.finalEndDate));
    const periodEnd = new Date(Math.max(result.startDate, result.finalEndDate));

    await ensureHolidayYearsLoaded(selectedHolidaySystem, getYearsInRange(periodStart, periodEnd));

    const coverage = await checkHolidayDataCoverage(periodStart, periodEnd, selectedHolidaySystem);
    if (!coverage.isComplete) {
        result.holidayDataWarning = generateHolidayWarning(coverage, selectedHolidaySystem);
    }

    return result;
}

const MAX_RENDERED_CALENDAR_MONTHS = 12;

function renderCalendar(result) {
    const container = document.getElementById('calendar-container');
    container.replaceChildren(); // Clear previous content safely

    // Create legend using safe DOM manipulation instead of innerHTML
    const legend = document.createElement('div');
    legend.className = 'calendar-legend';

    // Define legend items with their styles and labels
    const legendLabels = appStrings?.legend || {};
    const legendItems = [
        { color: 'var(--accent)', label: legendLabels.startOfPeriod || 'Start of period' },
        { color: 'var(--accent-hover)', label: legendLabels.endOfPeriod || 'End of period' },
        { color: 'oklch(0.91 0.04 310)', border: '1px dashed oklch(0.45 0.14 310)', label: legendLabels.eventDate || 'Event Date' },
        { background: 'linear-gradient(to bottom right, var(--accent) 0%, var(--accent) 49%, oklch(0.91 0.04 310) 51%, oklch(0.91 0.04 310) 100%)', border: '1px dashed oklch(0.45 0.14 310)', label: legendLabels.startEventDate || 'Start + Event Date' },
        { color: 'var(--accent-soft)', label: legendLabels.workingDay || 'Working Day' },
        { color: 'oklch(0.91 0.06 86)', label: legendLabels.holiday || 'Holiday' },
        { color: 'oklch(0.9 0.015 232)', border: '1px solid var(--border-strong)', label: legendLabels.weekend || 'Weekend' },
        { border: '1px solid var(--accent)', label: legendLabels.inPeriod || 'In Period' },
        { border: '1px dashed var(--accent)', label: legendLabels.extension || 'Extension' },
        { border: '2px solid var(--danger)', label: legendLabels.today || 'Today' }
    ];

    // Create each legend item safely
    legendItems.forEach(item => {
        const legendItem = document.createElement('div');
        legendItem.className = 'legend-item';

        const legendColor = document.createElement('div');
        legendColor.className = 'legend-color';

        // Apply styles safely
        if (item.color) {
            legendColor.style.backgroundColor = item.color;
        }
        if (item.background) {
            legendColor.style.background = item.background;
        }
        if (item.border) {
            legendColor.style.border = item.border;
        }

        const legendLabel = document.createElement('span');
        legendLabel.textContent = item.label;

        legendItem.appendChild(legendColor);
        legendItem.appendChild(legendLabel);
        legend.appendChild(legendItem);
    });
    container.appendChild(legend);

    // Create months container
    const monthsContainer = document.createElement('div');
    monthsContainer.className = 'calendar-months-container';
    container.appendChild(monthsContainer);

    // Get the date range to display
    const startDate = new Date(result.startDate);
    const endDate = new Date(result.finalEndDate);

    // For retroactive calculations, swap start and end dates for display purposes
    const displayStart = new Date(Math.min(startDate, endDate));
    const displayEnd = new Date(Math.max(startDate, endDate));

    const firstDisplayMonth = new Date(displayStart);
    firstDisplayMonth.setDate(1);
    const lastDisplayMonth = new Date(displayEnd);
    lastDisplayMonth.setDate(1);
    const monthCount = (displayEnd.getFullYear() - displayStart.getFullYear()) * 12
        + displayEnd.getMonth() - displayStart.getMonth() + 1;
    const abbreviated = monthCount > MAX_RENDERED_CALENDAR_MONTHS;

    // Bound rendering before allocating month DOM, independently of calculation validation.
    const months = abbreviated
        ? [firstDisplayMonth, lastDisplayMonth]
        : Array.from({ length: monthCount }, (_, index) => {
            const month = new Date(firstDisplayMonth);
            month.setMonth(month.getMonth() + index);
            return month;
        });

    months.forEach((month, index) => {
        if (abbreviated && index === 1) {
            const gap = document.createElement('p');
            gap.className = 'calendar-time-jump';
            gap.textContent = interpolateString(
                appStrings?.ui?.calendarTimeJump || 'Time jump: {count} months not shown',
                { count: monthCount - 2 }
            );
            monthsContainer.appendChild(gap);
        }
        const monthWrapper = document.createElement('div');
        monthWrapper.className = 'calendar-month-wrapper';
        monthsContainer.appendChild(monthWrapper);
        renderMonthCalendar(month, result, monthWrapper);
    });
}

/**
 * Render a single month's calendar into a DOM container, marking weekends, holidays, working days, the calculated period, start/event/end dates, and any extension days.
 *
 * The function appends a month header and a Monday-starting 7xN grid to `container`. For each day in the month it adds CSS classes such as:
 * - `weekend`, `holiday`, `working-day`, `today`
 * - `in-period` (days between the calculation's start and final end)
 * - `start-date`, `event-date`, `end-date`, `start-event-date` (when a day matches multiple roles)
 * - `extension` (days added beyond the initial end date to satisfy rules)
 *
 * @param {Date} date - A Date whose month and year determine the calendar month to render (day component is ignored).
 * @param {Object} result - Calculation result object containing at least `startDate`, `finalEndDate`, `initialEndDate`, and `eventDate` (Date objects) used to determine period and markers.
 * @param {HTMLElement} container - DOM element to receive the rendered month header and calendar grid.
 */
function renderMonthCalendar(date, result, container) {
    // Create month header
    const monthHeader = document.createElement('div');
    monthHeader.className = 'calendar-month-header';
    monthHeader.textContent = date.toLocaleString('default', { month: 'long', year: 'numeric' });
    container.appendChild(monthHeader);

    // Create calendar grid
    const calendar = document.createElement('div');
    calendar.className = 'calendar';

    // Add day headers - Start with Monday
    const header = document.createElement('div');
    header.className = 'calendar-header';
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    days.forEach(day => {
        const dayHeader = document.createElement('div');
        dayHeader.textContent = day;
        header.appendChild(dayHeader);
    });
    calendar.appendChild(header);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Get first day of month and last day of month
    const firstDay = new Date(date.getFullYear(), date.getMonth(), 1);
    const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0);

    // Calculate padding for Monday start
    let firstDayPadding = firstDay.getDay() - 1;
    if (firstDayPadding === -1) firstDayPadding = 6; // Sunday should be 6 when starting on Monday

    // Create a grid of all days
    const totalDays = firstDayPadding + lastDay.getDate();
    const totalWeeks = Math.ceil(totalDays / 7);

    // Create week rows
    for (let week = 0; week < totalWeeks; week++) {
        const weekRow = document.createElement('div');
        weekRow.className = 'calendar-week';

        // Add days in this week
        for (let weekday = 0; weekday < 7; weekday++) {
            const dayNumber = week * 7 + weekday - firstDayPadding + 1;
            const dayElement = document.createElement('div');
            dayElement.className = 'calendar-day';

            if (dayNumber > 0 && dayNumber <= lastDay.getDate()) {
                const currentDate = new Date(date.getFullYear(), date.getMonth(), dayNumber);
                dayElement.textContent = dayNumber;

                // Add appropriate classes based on the day's properties
                if (isWeekend(currentDate)) {
                    dayElement.classList.add('weekend');
                }
                if (isHolidaySync(currentDate)) {
                    dayElement.classList.add('holiday');
                }
                if (isWorkingDaySync(currentDate)) {
                    dayElement.classList.add('working-day');
                }

                if (isSameDay(currentDate, today)) {
                    dayElement.classList.add('today');
                }

                // For retroactive calculations, we need to check if the date is between end and start
                // For forward calculations, we check if the date is between start and end
                const periodStart = new Date(Math.min(result.startDate, result.finalEndDate));
                const periodEnd = new Date(Math.max(result.startDate, result.finalEndDate));

                // Check if this day is in the calculated period
                if (currentDate >= periodStart && currentDate <= periodEnd) {
                    dayElement.classList.add('in-period');
                }

                // Mark start and end dates - for retroactive calculations, these are reversed
                const isStartDate = isSameDay(currentDate, result.startDate);
                const isEventDate = isSameDay(currentDate, result.eventDate);
                const isEndDate = isSameDay(currentDate, result.finalEndDate);

                if (isStartDate && isEventDate) {
                    // Both start and event date - show diagonal split
                    dayElement.classList.add('start-event-date');
                } else if (isStartDate) {
                    dayElement.classList.add('start-date');
                } else if (isEventDate) {
                    dayElement.classList.add('event-date');
                }

                if (isEndDate) {
                    dayElement.classList.add('end-date');
                }

                // Mark extension days - need to handle both forward and retroactive cases
                if (result.initialEndDate) {
                    const isForward = result.startDate <= result.finalEndDate;
                    if (isForward && currentDate > result.initialEndDate && currentDate <= result.finalEndDate) {
                        dayElement.classList.add('extension');
                    } else if (!isForward && currentDate < result.initialEndDate && currentDate >= result.finalEndDate) {
                        dayElement.classList.add('extension');
                    }
                }
            }

            weekRow.appendChild(dayElement);
        }

        calendar.appendChild(weekRow);
    }

    container.appendChild(calendar);
}

// Helper function to compare dates without time
function isSameDay(date1, date2) {
    return date1.getFullYear() === date2.getFullYear() &&
        date1.getMonth() === date2.getMonth() &&
        date1.getDate() === date2.getDate();
}



/**
 * Build a safe DOM element that displays a calculation result (dates, explanations, warnings, and export controls).
 *
 * Creates a container element showing the final end date, the selected holiday system, any holiday-data warning (HTML stripped), the regulation explanations (links allowed only for validated EUR-Lex hrefs), export buttons (calendar / share), and the calendar visualization.
 *
 * Side effects: stores the provided result on `window.currentCalculationResult`, calls `renderCalendar(result)`, and wires export button handlers (opens modal / copies permalink). The holiday-data warning text is sanitized by stripping all HTML before display.
 *
 * @param {Object} result - Calculation result object produced by calculatePeriod.
 * @returns {HTMLElement} The root DOM element containing the rendered result UI.
 */
function createResultElement(result) {
    const container = document.createElement('div');
    container.className = 'result-container';

    // Add the final end date
    const endDateDiv = document.createElement('div');
    endDateDiv.className = 'result-date';
    const endDateLabel = appStrings?.ui?.endDateLabel || 'End Date: {endDate}';
    endDateDiv.textContent = interpolateString(endDateLabel, { endDate: formatDateTime(result.finalEndDate) });
    container.appendChild(endDateDiv);

    // Add holiday system information
    const getHolidaySystemNames = () => appStrings?.holidaySystems || {};

    const holidaySystemDiv = document.createElement('div');
    holidaySystemDiv.className = 'result-meta';
    const holidaySystemNames = getHolidaySystemNames();
    const systemName = holidaySystemNames[selectedHolidaySystem] || selectedHolidaySystem;
    const holidayInfo = appStrings?.ui?.holidaySystemInfo || 'Using {systemName} public holidays';
    holidaySystemDiv.textContent = interpolateString(holidayInfo, { systemName });
    container.appendChild(holidaySystemDiv);

    // Add holiday data warning if applicable
    if (result.holidayDataWarning) {
        const warningDiv = document.createElement('div');
        warningDiv.className = 'holiday-warning';

        // Safely extract and display the warning message by completely stripping all HTML
        // This prevents any potential HTML injection vulnerabilities
        let cleanWarning = result.holidayDataWarning;
        let previousWarning;
        do {
            previousWarning = cleanWarning;
            cleanWarning = cleanWarning.replace(/<[^>]*>/g, '');
        } while (previousWarning !== cleanWarning);

        // Use textContent to safely set the warning text (no HTML interpretation)
        warningDiv.textContent = cleanWarning;
        container.appendChild(warningDiv);
    }

    // Add explanation
    const explanationDiv = document.createElement('div');
    explanationDiv.className = 'result-explanation';

    // Step 1: Always explain Article 3(1)
    if (result.explanation.length > 0 && result.explanation[0].includes('Article 3(1)')) {
        const para1 = document.createElement('span');
        // The explanation may contain links, so we need to handle them safely
        const explanation = result.explanation[0];
        if (explanation.includes('<a href=')) {
            // Parse links safely - only allow specific EUR-Lex links
            const linkRegex = /<a href="(https:\/\/eur-lex\.europa\.eu[^"]*)"[^>]*>([^<]*)<\/a>/g;
            let lastIndex = 0;
            let match;

            while ((match = linkRegex.exec(explanation)) !== null) {
                // Add text before the link
                if (match.index > lastIndex) {
                    const textNode = document.createTextNode(explanation.substring(lastIndex, match.index));
                    para1.appendChild(textNode);
                }

                // Create safe link
                const link = document.createElement('a');
                link.href = match[1]; // Already validated by regex to be EUR-Lex domain
                link.target = '_blank';
                link.rel = 'noopener';
                link.textContent = match[2];
                para1.appendChild(link);

                lastIndex = match.index + match[0].length;
            }

            // Add remaining text
            if (lastIndex < explanation.length) {
                const textNode = document.createTextNode(explanation.substring(lastIndex));
                para1.appendChild(textNode);
            }
        } else {
            para1.textContent = explanation;
        }
        explanationDiv.appendChild(para1);
    }

    // Check which rules were applied
    const article34Applied = result.appliedRules.some(rule => rule.includes('Article 3(4)'));
    const article35Applied = result.appliedRules.some(rule => rule.includes('Article 3(5)'));

    // Step 2: Explain initial end date calculation
    if (result.initialEndDate) {
        const initialDateStr = formatDate(result.initialEndDate);

        if (article34Applied) {
            // For Article 3(4), the final end date is the extended date
            const br = document.createElement('br');
            explanationDiv.appendChild(br);
            const para2 = document.createElement('span');
            para2.textContent = `The original end date (${initialDateStr}) falls on a non-working day, so according to Article 3(4), the period has been extended to the next working day (${formatDate(result.finalEndDate)}).`;
            explanationDiv.appendChild(para2);
        }
    }

    // Step 3: Explain Article 3(5) if applied
    if (article35Applied && result.explanation.find(exp => exp.includes('Article 3(5)'))) {
        const br = document.createElement('br');
        explanationDiv.appendChild(br);
        const para3 = document.createElement('span');
        para3.textContent = result.explanation.find(exp => exp.includes('Article 3(5)'));
        explanationDiv.appendChild(para3);
    }

    container.appendChild(explanationDiv);

    // Add calendar export section
    const exportDiv = document.createElement('div');
    exportDiv.className = 'result-actions';

    const buttonContainer = document.createElement('div');
    buttonContainer.className = 'result-action-buttons';

    const calendarBtn = document.createElement('button');
    calendarBtn.className = 'calendar-export-trigger';
    calendarBtn.textContent = 'Export to Calendar';
    calendarBtn.onclick = openCalendarModal;
    buttonContainer.appendChild(calendarBtn);

    const shareBtn = document.createElement('button');
    shareBtn.className = 'calendar-export-trigger';
    shareBtn.title = 'Copy shareable link';
    shareBtn.textContent = 'Share Link';
    shareBtn.onclick = copyPermalinkToClipboard;
    buttonContainer.appendChild(shareBtn);

    exportDiv.appendChild(buttonContainer);
    container.appendChild(exportDiv);

    // Store the current result for export functions
    window.currentCalculationResult = result;

    // Render the calendar visualization
    renderCalendar(result);

    return container;
}

/**
 * Get the calendar years for which holiday data exists for a holiday system.
 * @param {string} holidaySystem - Holiday system code (one of the available holiday systems, e.g. "EP", "DE").
 * @returns {number[]} An array of available years for the specified system, sorted ascending; empty array if no data is available.
 */
async function getHolidayDataYears(holidaySystem) {
    await loadHolidayDataFile(holidaySystem);
    return availableYearsCache[holidaySystem] || [];
}

/**
 * Determine whether holiday data fully covers the calendar range between two dates for a given holiday system.
 *
 * For the default holiday system, treats years that contain only New Year week entries (Jan 1–7) as incomplete
 * when the requested period in that year extends beyond January 7; for other systems, requires the year to be listed
 * among available years.
 *
 * @param {Date} startDate - Inclusive start of the period to check.
 * @param {Date} endDate - Inclusive end of the period to check.
 * @param {string} holidaySystem - Holiday system identifier (one of AVAILABLE_HOLIDAY_SYSTEMS).
 * @returns {{isComplete: boolean, missingYears: number[], availableYears: number[]}} Object describing coverage:
 *   - `isComplete`: `true` if holiday data covers every year spanned by the period, `false` otherwise.
 *   - `missingYears`: list of years that lack sufficient holiday data for the requested period.
 *   - `availableYears`: list of years for which holiday data exists for the given system.
 */
async function checkHolidayDataCoverage(startDate, endDate, holidaySystem) {
    checkCalendarSpan(startDate, endDate);
    const availableYears = await getHolidayDataYears(holidaySystem);
    const startYear = startDate.getFullYear();
    const endYear = endDate.getFullYear();

    const missingYears = [];

    for (let year = startYear; year <= endYear; year++) {
        if (holidaySystem === DEFAULT_HOLIDAY_SYSTEM) {
            const yearHolidays = await getHolidayDatesForYear(holidaySystem, year);

            if (yearHolidays.length === 0) {
                // No data at all for this year
                missingYears.push(year);
            } else {
                // Check if we only have New Year period data (first week of January)
                const hasOnlyNewYearDays = yearHolidays.every(dateStr => {
                    const date = dateStr.split('-');
                    return date[1] === '01' && parseInt(date[2]) <= 7; // First week
                });

                if (hasOnlyNewYearDays) {
                    // If we only have January 1-7 holidays, we don't have the full year's holidays
                    const yearEarlyJan = new Date(year, 0, 7, 23, 59, 59, 999); // End of Jan 7

                    // Check if any part of our period in this year extends beyond the New Year period
                    const periodStartInYear = year === startYear ? startDate : new Date(year, 0, 1);
                    const periodEndInYear = year === endYear ? endDate : new Date(year, 11, 31, 23, 59, 59, 999);

                    if (periodEndInYear > yearEarlyJan) {
                        // Period extends beyond New Year data coverage
                        missingYears.push(year);
                    }
                }
            }
        } else {
            // Non-EP systems: simple check for year availability
            if (!availableYears.includes(year)) {
                missingYears.push(year);
            }
        }
    }

    return {
        isComplete: missingYears.length === 0,
        missingYears: missingYears,
        availableYears: availableYears
    };
}

// Function to generate holiday data warning message
function generateHolidayWarning(coverage, holidaySystem) {
    if (coverage.isComplete) {
        return null;
    }

    const holidaySystemNames = appStrings?.holidaySystems || {};
    const systemName = holidaySystemNames[holidaySystem] || holidaySystem;
    const missingYearsStr = coverage.missingYears.join(', ');
    const availableYearsStr = coverage.availableYears.length > 0 ?
        coverage.availableYears.join(', ') : 'none';

    const isSingle = coverage.missingYears.length === 1;
    const plural = coverage.missingYears.length > 1 ? 's' : '';

    let warningTemplate;

    if (holidaySystem === 'EP' && coverage.missingYears.length > 0) {
        // Special message for European Parliament partial data
        warningTemplate = isSingle ?
            (appStrings?.holidayWarnings?.epWarningSingle || 'EP warning') :
            (appStrings?.holidayWarnings?.epWarning || 'EP warning');
    } else {
        warningTemplate = isSingle ?
            (appStrings?.holidayWarnings?.memberStateWarningSingle || 'Member state warning') :
            (appStrings?.holidayWarnings?.memberStateWarning || 'Member state warning');
    }

    return interpolateString(warningTemplate, {
        systemName,
        missingYears: missingYearsStr,
        plural,
        availableYears: availableYearsStr
    });
}

// Function to format date for iCal (YYYYMMDDTHHMMSSZ)
function formatICalDate(date) {
    return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

// Function to format date for iCal (YYYYMMDD for all-day events)
function formatICalAllDayDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}${month}${day}`;
}

// Security function to sanitize text for iCal format
function sanitizeICalText(text) {
    if (!text) return '';

    return text
        // Limit length to reasonable size (75 chars per RFC 5545 line folding, but we'll be more generous for titles)
        .slice(0, 100)
        // Remove line breaks and carriage returns (critical for preventing injection)
        .replace(/[\r\n\u2028\u2029]/g, '')
        // Remove other control characters except tab
        .replace(/[\x00-\x08\x0B-\x1F\x7F]/g, '')
        // Escape iCal special characters according to RFC 5545
        .replace(/\\/g, '\\\\')  // Backslash must be escaped first
        .replace(/;/g, '\\;')    // Semicolon
        .replace(/,/g, '\\,')    // Comma
        .replace(/"/g, '\\"')    // Quote (though not strictly required in all contexts)
        // Trim whitespace
        .trim();
}

// Security function to sanitize text for URL parameters
function sanitizeUrlText(text) {
    if (!text) return '';

    return text
        // Limit length for URLs (browsers have limits, Google Calendar has specific limits)
        .slice(0, 100)
        // Remove line breaks and control characters
        .replace(/[\r\n\u2028\u2029\x00-\x1F\x7F]/g, '')
        // Trim whitespace
        .trim();
}

// Client-side validation function for event names
function validateEventName(text) {
    if (!text) return { valid: true, sanitized: '' };

    // Check for obviously malicious patterns
    const suspiciousPatterns = [
        /BEGIN:/i,
        /END:/i,
        /VEVENT/i,
        /VALARM/i,
        /VTODO/i,
        /VJOURNAL/i,
        /javascript:/i,
        /data:/i,
        /vbscript:/i,
        /&subject=/i,      // URL parameter injection
        /&dates=/i,        // Calendar URL injection  
        /<script/i,        // Script tag injection
        /"><script/i,      // Attribute breakout + script
        /\s*\[\s*\]/,      // Suspicious brackets
        /\{\{.*\}\}/,      // Template injection patterns
        /\$\{.*\}/,        // Template literal injection
        /%[0-9a-f]{2}/i,   // URL encoded characters (suspicious in event names)
        /\\x[0-9a-f]{2}/i, // Hex encoded characters
        /\\u[0-9a-f]{4}/i  // Unicode escape sequences
    ];

    for (const pattern of suspiciousPatterns) {
        if (pattern.test(text)) {
            return {
                valid: false,
                error: appStrings?.ui?.validationErrorInvalidChars || 'Invalid characters',
                sanitized: ''
            };
        }
    }

    // Check for too many special characters (might indicate injection attempt)
    const specialCharCount = (text.match(/[<>\"&;{}\\]/g) || []).length;
    if (specialCharCount > 3) {
        return {
            valid: false,
            error: appStrings?.ui?.validationErrorTooManySpecialChars || 'Too many special characters',
            sanitized: text.replace(/[<>\"&;{}\\]/g, '').trim()
        };
    }

    // Length check
    if (text.length > 100) {
        return {
            valid: false,
            error: appStrings?.ui?.validationErrorTooLong || 'Too long',
            sanitized: text.slice(0, 100)
        };
    }

    // Basic sanitization for display
    const sanitized = text
        .replace(/[\r\n\u2028\u2029\x00-\x1F\x7F]/g, '')
        .trim();

    return { valid: true, sanitized };
}

// Function to generate deadline export (all-day event with reminder)
function generateDeadlineICalEvent(result, deadlineName, periodDescription) {
    const now = new Date();
    const deadlineDate = new Date(result.finalEndDate);

    // For all-day event on deadline day
    const startAllDay = new Date(deadlineDate);
    startAllDay.setHours(0, 0, 0, 0);

    const endAllDay = new Date(deadlineDate);
    endAllDay.setDate(endAllDay.getDate() + 1); // iCal end date is exclusive for all-day events
    endAllDay.setHours(0, 0, 0, 0);

    const eventId = `deadline-${now.getTime()}@eu-periods-calculator.com`;

    // Sanitize user input for iCal format
    const safeTitle = sanitizeICalText(deadlineName) || 'EU Regulation 1182/71 Deadline';
    const safePeriodDescription = sanitizeICalText(periodDescription);

    // Build description with safe, static content
    const description = `Calculated deadline based on EU Regulation 1182/71\\n\\n` +
        `Period: ${safePeriodDescription}\\n` +
        `Event Date: ${sanitizeICalText(formatDate(result.eventDate))}\\n` +
        `Calculated End Date: ${sanitizeICalText(formatDateTime(result.finalEndDate))}\\n\\n` +
        `Applied Rules:\\n${result.appliedRules.map(rule => sanitizeICalText(rule)).join('\\n')}\\n\\n` +
        `Generated by https://time-limits.bdamokos.org`;

    const icalContent = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//EU Time Limits Calculator//EN
CALSCALE:GREGORIAN
METHOD:PUBLISH
BEGIN:VEVENT
UID:${eventId}
DTSTART;VALUE=DATE:${formatICalAllDayDate(startAllDay)}
DTEND;VALUE=DATE:${formatICalAllDayDate(endAllDay)}
SUMMARY:${safeTitle}
DESCRIPTION:${description}
STATUS:CONFIRMED
TRANSP:OPAQUE
BEGIN:VALARM
ACTION:DISPLAY
DESCRIPTION:Reminder: ${safeTitle}
TRIGGER:-P1D
END:VALARM
END:VEVENT
END:VCALENDAR`;

    return icalContent;
}

// Function to generate period export (multi-day event spanning the period)
function generatePeriodICalEvent(result, deadlineName, periodDescription) {
    const now = new Date();
    const startDate = new Date(result.eventDate);
    const endDate = new Date(result.finalEndDate);

    // For all-day events spanning multiple days
    const startAllDay = new Date(startDate);
    startAllDay.setHours(0, 0, 0, 0);

    const endAllDay = new Date(endDate);
    endAllDay.setDate(endAllDay.getDate() + 1); // iCal end date is exclusive
    endAllDay.setHours(0, 0, 0, 0);

    const eventId = `period-${now.getTime()}@eu-periods-calculator.com`;

    // Sanitize user input for iCal format
    const safeName = sanitizeICalText(deadlineName) || 'Legal Deadline';
    const title = `EU Period: ${safeName}`;
    const safePeriodDescription = sanitizeICalText(periodDescription);

    // Build description with safe, static content
    const description = `EU Regulation 1182/71 Period Calculation\\n\\n` +
        `Period: ${safePeriodDescription}\\n` +
        `Start (Event Date): ${sanitizeICalText(formatDate(result.eventDate))}\\n` +
        `End (Deadline): ${sanitizeICalText(formatDateTime(result.finalEndDate))}\\n\\n` +
        `Applied Rules:\\n${result.appliedRules.map(rule => sanitizeICalText(rule)).join('\\n')}\\n\\n` +
        `This event spans the entire calculated period.\\n\\n` +
        `Generated by https://time-limits.bdamokos.org`;

    const icalContent = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//EU Time Limits Calculator//EN
CALSCALE:GREGORIAN
METHOD:PUBLISH
BEGIN:VEVENT
UID:${eventId}
DTSTART;VALUE=DATE:${formatICalAllDayDate(startAllDay)}
DTEND;VALUE=DATE:${formatICalAllDayDate(endAllDay)}
SUMMARY:${title}
DESCRIPTION:${description}
STATUS:CONFIRMED
TRANSP:TRANSPARENT
END:VEVENT
END:VCALENDAR`;

    return icalContent;
}

// Function to download iCal file
function downloadICalFile(content, filename) {
    const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
}

// Function to generate Google Calendar web links
function generateGoogleCalendarLink(result, deadlineName, periodDescription, isDeadline = true) {
    if (isDeadline) {
        // Deadline - all day event
        const deadlineDate = new Date(result.finalEndDate);
        const endDate = new Date(result.finalEndDate);
        endDate.setDate(endDate.getDate() + 1); // Google expects end date to be exclusive

        // Sanitize and encode for URL
        const safeTitle = sanitizeUrlText(deadlineName) || 'EU Regulation 1182/71 Deadline';
        const title = encodeURIComponent(safeTitle);
        const startDateStr = formatICalAllDayDate(deadlineDate);
        const endDateStr = formatICalAllDayDate(endDate);

        // Build description with sanitized content
        const safePeriodDescription = sanitizeUrlText(periodDescription);
        const description = encodeURIComponent(
            `Calculated deadline based on EU Regulation 1182/71\n\n` +
            `Period: ${safePeriodDescription}\n` +
            `Event Date: ${formatDate(result.eventDate)}\n` +
            `Calculated End Date: ${formatDateTime(result.finalEndDate)}\n\n` +
            `Applied Rules: ${result.appliedRules.map(rule => sanitizeUrlText(rule)).join(', ')}\n\n` +
            `Generated by https://time-limits.bdamokos.org`
        );

        return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${startDateStr}/${endDateStr}&details=${description}`;
    } else {
        // Period view - all day event
        const startDate = new Date(result.eventDate);
        const endDate = new Date(result.finalEndDate);
        endDate.setDate(endDate.getDate() + 1); // Google expects end date to be exclusive

        // Sanitize and encode for URL
        const safeName = sanitizeUrlText(deadlineName) || 'Legal Deadline';
        const title = encodeURIComponent(`EU Period: ${safeName}`);
        const startDateStr = formatICalAllDayDate(startDate);
        const endDateStr = formatICalAllDayDate(endDate);

        // Build description with sanitized content
        const safePeriodDescription = sanitizeUrlText(periodDescription);
        const description = encodeURIComponent(
            `EU Regulation 1182/71 Period Calculation\n\n` +
            `Period: ${safePeriodDescription}\n` +
            `Start (Event Date): ${formatDate(result.eventDate)}\n` +
            `End (Deadline): ${formatDateTime(result.finalEndDate)}\n\n` +
            `Applied Rules: ${result.appliedRules.map(rule => sanitizeUrlText(rule)).join(', ')}\n\n` +
            `This event spans the entire calculated period.\n\n` +
            `Generated by https://time-limits.bdamokos.org`
        );

        return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${startDateStr}/${endDateStr}&details=${description}`;
    }
}

// Function to generate Outlook web links
function generateOutlookWebLink(result, deadlineName, periodDescription, isDeadline = true) {
    if (isDeadline) {
        // Deadline - all day event
        const deadlineDate = new Date(result.finalEndDate);
        const endDate = new Date(result.finalEndDate);
        endDate.setDate(endDate.getDate() + 1); // Outlook expects end date to be exclusive

        // Sanitize and encode for URL
        const safeTitle = sanitizeUrlText(deadlineName) || 'EU Regulation 1182/71 Deadline';
        const title = encodeURIComponent(safeTitle);
        const startDateStr = formatICalAllDayDate(deadlineDate);
        const endDateStr = formatICalAllDayDate(endDate);

        // Build description with sanitized content
        const safePeriodDescription = sanitizeUrlText(periodDescription);
        const description = encodeURIComponent(
            `Calculated deadline based on EU Regulation 1182/71\n\n` +
            `Period: ${safePeriodDescription}\n` +
            `Event Date: ${formatDate(result.eventDate)}\n` +
            `Calculated End Date: ${formatDateTime(result.finalEndDate)}\n\n` +
            `Applied Rules: ${result.appliedRules.map(rule => sanitizeUrlText(rule)).join(', ')}\n\n` +
            `Generated by https://time-limits.bdamokos.org`
        );

        return `https://outlook.live.com/calendar/0/deeplink/compose?subject=${title}&startdt=${startDateStr}&enddt=${endDateStr}&allday=true&body=${description}`;
    } else {
        // Period view - all day event
        const startDate = new Date(result.eventDate);
        const endDate = new Date(result.finalEndDate);
        endDate.setDate(endDate.getDate() + 1); // Outlook expects end date to be exclusive

        // Sanitize and encode for URL
        const safeName = sanitizeUrlText(deadlineName) || 'Legal Deadline';
        const title = encodeURIComponent(`EU Period: ${safeName}`);
        const startDateStr = formatICalAllDayDate(startDate);
        const endDateStr = formatICalAllDayDate(endDate);

        // Build description with sanitized content
        const safePeriodDescription = sanitizeUrlText(periodDescription);
        const description = encodeURIComponent(
            `EU Regulation 1182/71 Period Calculation\n\n` +
            `Period: ${safePeriodDescription}\n` +
            `Start (Event Date): ${formatDate(result.eventDate)}\n` +
            `End (Deadline): ${formatDateTime(result.finalEndDate)}\n\n` +
            `Applied Rules: ${result.appliedRules.map(rule => sanitizeUrlText(rule)).join(', ')}\n\n` +
            `This event spans the entire calculated period.\n\n` +
            `Generated by https://time-limits.bdamokos.org`
        );

        return `https://outlook.live.com/calendar/0/deeplink/compose?subject=${title}&startdt=${startDateStr}&enddt=${endDateStr}&allday=true&body=${description}`;
    }
}

// Modal functions
let lastFocusedElement = null;
let modalKeydownHandler = null;

function getFocusableElements(container) {
    if (!container) return [];
    return Array.from(
        container.querySelectorAll(
            'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
    ).filter(element => !element.hasAttribute('disabled') && element.getAttribute('aria-hidden') !== 'true');
}

function isCalendarModalOpen() {
    const modal = document.getElementById('calendarModal');
    return modal && modal.getAttribute('aria-hidden') === 'false';
}

function openCalendarModal() {
    if (!window.currentCalculationResult) return;

    const modal = document.getElementById('calendarModal');
    if (!modal) return;
    lastFocusedElement = document.activeElement;
    modal.style.display = 'flex';
    modal.setAttribute('aria-hidden', 'false');

    if (modalKeydownHandler) {
        document.removeEventListener('keydown', modalKeydownHandler);
    }

    modalKeydownHandler = function (event) {
        if (event.key !== 'Tab') return;
        const focusableElements = getFocusableElements(modal);
        if (focusableElements.length === 0) {
            event.preventDefault();
            return;
        }
        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (event.shiftKey && document.activeElement === firstElement) {
            event.preventDefault();
            lastElement.focus();
        } else if (!event.shiftKey && document.activeElement === lastElement) {
            event.preventDefault();
            firstElement.focus();
        }
    };

    document.addEventListener('keydown', modalKeydownHandler);

    setTimeout(() => {
        const eventNameInput = document.getElementById('modalDeadlineName');
        if (eventNameInput) {
            if (window.permalinkEventName && !eventNameInput.value) {
                eventNameInput.value = window.permalinkEventName;
            }
            eventNameInput.focus();
        } else {
            const focusableElements = getFocusableElements(modal);
            if (focusableElements.length > 0) {
                focusableElements[0].focus();
            }
        }
    }, 100);
}

function closeCalendarModal() {
    const modal = document.getElementById('calendarModal');
    if (!modal) return;
    modal.style.display = 'none';
    modal.setAttribute('aria-hidden', 'true');

    if (modalKeydownHandler) {
        document.removeEventListener('keydown', modalKeydownHandler);
        modalKeydownHandler = null;
    }

    if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
        lastFocusedElement.focus();
    }
    lastFocusedElement = null;
}

// Modal export handler
function handleModalExport(exportType, format) {
    if (!window.currentCalculationResult) return;

    const deadlineNameInput = document.getElementById('modalDeadlineName');
    const deadlineName = deadlineNameInput.value || '';

    // Validate event name client-side
    const validation = validateEventName(deadlineName);
    if (!validation.valid) {
        // Show error message
        showValidationError(deadlineNameInput, validation.error);
        return;
    }

    // Clear any existing validation errors
    clearValidationError(deadlineNameInput);

    const periodValue = document.getElementById('periodValue').value;
    const periodType = document.getElementById('periodType').value;
    const periodDescription = `${periodValue} ${periodType}`;

    // Use the validated/sanitized name
    const safeDeadlineName = validation.sanitized;

    if (exportType === 'deadline') {
        if (format === 'ical') {
            const icalContent = generateDeadlineICalEvent(window.currentCalculationResult, safeDeadlineName, periodDescription);
            const filename = `eu-deadline-${new Date().toISOString().split('T')[0]}.ics`;
            downloadICalFile(icalContent, filename);
        } else if (format === 'google') {
            const googleLink = generateGoogleCalendarLink(window.currentCalculationResult, safeDeadlineName, periodDescription, true);
            window.open(googleLink, '_blank', 'noopener');
        } else if (format === 'outlook') {
            const outlookLink = generateOutlookWebLink(window.currentCalculationResult, safeDeadlineName, periodDescription, true);
            window.open(outlookLink, '_blank', 'noopener');
        }
    } else if (exportType === 'period') {
        if (format === 'ical') {
            const icalContent = generatePeriodICalEvent(window.currentCalculationResult, safeDeadlineName, periodDescription);
            const filename = `eu-period-${new Date().toISOString().split('T')[0]}.ics`;
            downloadICalFile(icalContent, filename);
        } else if (format === 'google') {
            const googleLink = generateGoogleCalendarLink(window.currentCalculationResult, safeDeadlineName, periodDescription, false);
            window.open(googleLink, '_blank', 'noopener');
        } else if (format === 'outlook') {
            const outlookLink = generateOutlookWebLink(window.currentCalculationResult, safeDeadlineName, periodDescription, false);
            window.open(outlookLink, '_blank', 'noopener');
        }
    }

    // Close modal after export
    closeCalendarModal();
}

// Function to show validation error
function showValidationError(inputElement, errorMessage) {
    // Remove any existing error
    clearValidationError(inputElement);

    // Add error styling
    inputElement.classList.add('input-error');

    // Create error message element
    const errorDiv = document.createElement('div');
    errorDiv.className = 'validation-error';
    errorDiv.textContent = errorMessage;

    // Insert error message after the input
    inputElement.parentNode.insertBefore(errorDiv, inputElement.nextSibling);

    // Focus the input
    inputElement.focus();
}

// Function to clear validation error
function clearValidationError(inputElement) {
    // Reset input styling
    inputElement.classList.remove('input-error');

    // Remove error message
    const errorDiv = inputElement.parentNode.querySelector('.validation-error');
    if (errorDiv) {
        errorDiv.remove();
    }
}

// Browser-only code
if (typeof document !== 'undefined') {
    // Close modal when clicking outside
    document.addEventListener('click', function (event) {
        const modal = document.getElementById('calendarModal');
        if (event.target === modal) {
            closeCalendarModal();
        }
    });

    // Close modal with Escape key
    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape' && isCalendarModalOpen()) {
            closeCalendarModal();
        }
    });
}

/**
 * Handle the period form submission: prevent default browser submission, validate inputs, compute the period result, and render it into the #result container.
 *
 * If the selected period type is "hours" and no event time is provided, displays an alert and aborts processing. Reads form values (date, time, period value, period type), constructs the event DateTime, calls `calculatePeriod(...)`, clears previous results and appends the newly created result element.
 */
async function handleSubmit(event) {
    event.preventDefault();

    const eventDate = document.getElementById('eventDate').value;
    const eventTime = document.getElementById('eventTime').value;
    const periodType = document.getElementById('periodType').value;
    const rawPeriod = document.getElementById('periodValue').value;
    const periodValue = Number(rawPeriod);

    // Validate time input for hour-based calculations
    if (periodType === 'hours' && !eventTime) {
        alert('Event time is required for hour-based calculations');
        return;
    }

    // Create event date/time
    const eventDateTime = createEventDateTime(eventDate, eventTime);
    if (!eventDateTime) {
        alert(appStrings?.errors?.invalidDate || 'Please provide a valid event date and time.');
        return;
    }

    const result = await calculatePeriodForForm(eventDateTime, periodValue, periodType);
    if (!result) return;
    const resultContainer = document.getElementById('result');
    resultContainer.replaceChildren(); // Clear previous content safely
    resultContainer.appendChild(createResultElement(result));
}

let latestCalculationId = 0;

async function calculatePeriodForForm(eventDateTime, periodValue, periodType) {
    const calculationId = ++latestCalculationId;
    const resultContainer = document.getElementById('result');
    try {
        const result = await calculatePeriod(eventDateTime, periodValue, periodType);
        return calculationId === latestCalculationId ? result : null;
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        if (calculationId !== latestCalculationId) return null;
        const message = document.createElement('p');
        message.setAttribute('role', 'alert');
        message.textContent = error.message;
        resultContainer.replaceChildren(message);
        return null;
    }
}

// Permalink functionality
function generatePermalink(includeEventName = false) {
    if (typeof window === 'undefined') return '';

    const params = new URLSearchParams();

    // Get current form values
    const eventDate = document.getElementById('eventDate')?.value;
    const eventTime = document.getElementById('eventTime')?.value;
    const periodValue = document.getElementById('periodValue')?.value;
    const periodType = document.getElementById('periodType')?.value;

    // Add required parameters
    if (eventDate) params.set('date', eventDate);
    if (eventTime) params.set('time', eventTime);
    if (periodValue) params.set('period', periodValue);
    if (periodType) params.set('type', periodType);

    // Add settings
    if (selectedHolidaySystem !== 'EP') params.set('holidays', sanitizeHolidaySystem(selectedHolidaySystem));
    if (dateFormat !== 'dmy-text') params.set('format', sanitizeDateFormat(dateFormat));

    // Add event name if requested and available
    if (includeEventName) {
        const eventName = document.getElementById('modalDeadlineName')?.value;
        if (eventName) {
            const safeName = sanitizeUrlText(eventName);
            params.set('name', safeName);
        }
    }

    const baseUrl = window.location.origin + window.location.pathname;
    return params.toString() ? `${baseUrl}?${params.toString()}` : baseUrl;
}

function updateUrlFromForm() {
    if (typeof window === 'undefined' || typeof history === 'undefined') return;

    const permalink = generatePermalink();
    const newUrl = permalink;

    // Only update if URL would actually change
    if (newUrl !== window.location.href) {
        history.replaceState(null, '', newUrl);
    }
}

function loadStateFromUrl() {
    if (typeof window === 'undefined') return false;

    const urlParams = new URLSearchParams(window.location.search);
    let hasParams = false;

    // Load form values from URL
    const eventDate = urlParams.get('date');
    const eventTime = urlParams.get('time');
    const periodValue = urlParams.get('period');
    const periodType = urlParams.get('type');
    const eventName = urlParams.get('name');

    if (eventDate) {
        const eventDateInput = document.getElementById('eventDate');
        if (eventDateInput) {
            eventDateInput.value = eventDate;
            hasParams = true;
        }
    }

    if (eventTime) {
        const eventTimeInput = document.getElementById('eventTime');
        if (eventTimeInput) {
            eventTimeInput.value = eventTime;
            hasParams = true;
        }
    }

    if (periodValue) {
        const periodValueInput = document.getElementById('periodValue');
        if (periodValueInput) {
            periodValueInput.value = periodValue;
            hasParams = true;
        }
    }

    if (periodType) {
        const periodTypeSelect = document.getElementById('periodType');
        if (periodTypeSelect) {
            periodTypeSelect.value = periodType;
            hasParams = true;
        }
    }

    // Store event name for later use in modal
    if (eventName) {
        window.permalinkEventName = eventName;
        hasParams = true;
    }

    return hasParams;
}

function copyPermalinkToClipboard() {
    const permalink = generatePermalink(true); // Include event name if available

    if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(permalink).then(() => {
            showPermalinkFeedback(appStrings?.ui?.permalinkCopied || 'Copied!');
        }).catch(err => {
            console.error('Failed to copy permalink:', err);
            fallbackCopyToClipboard(permalink);
        });
    } else {
        fallbackCopyToClipboard(permalink);
    }
}

function fallbackCopyToClipboard(text) {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';
    textArea.style.left = '-999999px';
    textArea.style.top = '-999999px';
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();

    try {
        const successful = document.execCommand('copy');
        if (successful) {
            showPermalinkFeedback(appStrings?.ui?.permalinkCopied || 'Copied!');
        } else {
            showPermalinkFeedback(appStrings?.ui?.permalinkFailed || 'Failed to copy');
            promptManualCopy(text);
        }
    } catch (err) {
        console.error('Fallback copy failed:', err);
        showPermalinkFeedback(appStrings?.ui?.permalinkFailed || 'Failed to copy');
        promptManualCopy(text);
    } finally {
        document.body.removeChild(textArea);
    }
}

function promptManualCopy(text) {
    const input = prompt('Copy this permalink:', text);
    // User can select all and copy manually
}

function showPermalinkFeedback(message) {
    // Remove any existing feedback
    const existingFeedback = document.querySelector('.permalink-feedback');
    if (existingFeedback) {
        existingFeedback.remove();
    }

    // Create feedback element
    const feedback = document.createElement('div');
    feedback.className = 'permalink-feedback';
    feedback.textContent = message;

    document.body.appendChild(feedback);

    // Remove after 3 seconds
    setTimeout(() => {
        if (feedback.parentNode) {
            feedback.parentNode.removeChild(feedback);
        }
    }, 3000);
}

// Export for Node.js while preserving browser functionality
if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        calculatePeriod,
        renderCalendar,
        setHolidaySystem: async function (system) {
            selectedHolidaySystem = sanitizeHolidaySystem(system);
            await ensureHolidayYearLoaded(selectedHolidaySystem, CURRENT_YEAR);
            return selectedHolidaySystem;
        },
        getHolidaySystem: function () {
            return selectedHolidaySystem;
        },
        holidayData,
        getHolidayDatesForYear,
        getHolidayDataYears,
        checkHolidayDataCoverage,
        generateHolidayWarning,
        createEventDateTime
    };
} else if (typeof window !== 'undefined') {
    // Browser-specific code
    document.getElementById('periodForm').addEventListener('submit', handleSubmit);

    // Add event listener when the document is loaded
    document.addEventListener('DOMContentLoaded', function () {
        // Load state from URL first, then set defaults if no URL params
        const hasUrlParams = loadStateFromUrl();

        if (!hasUrlParams) {
            // Set default date to today only if no URL params
            const eventDateInput = document.getElementById('eventDate');
            const today = new Date();
            const year = today.getFullYear();
            const month = String(today.getMonth() + 1).padStart(2, '0');
            const day = String(today.getDate()).padStart(2, '0');
            eventDateInput.value = `${year}-${month}-${day}`;
        }

        updateEventDateDisplay();
        const eventDateInput = document.getElementById('eventDate');
        eventDateInput.addEventListener('change', updateEventDateDisplay);
        eventDateInput.addEventListener('input', updateEventDateDisplay);

        // Add event listener to period type select to toggle time input requirement
        const periodTypeSelect = document.getElementById('periodType');
        const eventTimeInput = document.getElementById('eventTime');

        periodTypeSelect.addEventListener('change', function () {
            if (this.value === 'hours') {
                eventTimeInput.required = true;
            } else {
                eventTimeInput.required = false;
            }
            updateCalculation().catch(console.error);
        });

        // Add event listeners for all input changes
        const formInputs = document.querySelectorAll('#periodForm input, #periodForm select');
        formInputs.forEach(input => {
            input.addEventListener('change', () => updateCalculation().catch(console.error));
            input.addEventListener('input', () => updateCalculation().catch(console.error));
        });

        // Add event listeners for preset buttons
        const presetButtons = document.querySelectorAll('.preset-btn');
        presetButtons.forEach(button => {
            button.addEventListener('click', function () {
                const value = this.getAttribute('data-value');
                const type = this.getAttribute('data-type');
                const workingDays = this.getAttribute('data-working') === 'true';

                document.getElementById('periodValue').value = value;
                document.getElementById('periodType').value = workingDays ? 'working-days' : type;

                updateCalculation().catch(console.error);
            });
        });

        // Settings panel handling
        const settingsBtn = document.getElementById('settings-btn');
        const settingsPanel = document.getElementById('settings-panel');
        const dateFormatSelect = document.getElementById('dateFormatSelect');
        const holidaySystemSelect = document.getElementById('holidaySystemSelect');

        if (dateFormatSelect) {
            dateFormatSelect.value = dateFormat;
            dateFormatSelect.addEventListener('change', function () {
                dateFormat = this.value;
                setCookie('dateFormat', dateFormat, 365);
                updateEventDateDisplay();
                updateCalculation().catch(console.error);
            });
        }

        if (holidaySystemSelect) {
            holidaySystemSelect.value = selectedHolidaySystem;
            holidaySystemSelect.addEventListener('change', async function () {
                selectedHolidaySystem = sanitizeHolidaySystem(this.value);
                await ensureHolidayYearLoaded(selectedHolidaySystem, CURRENT_YEAR);
                setCookie('holidaySystem', selectedHolidaySystem, 365);
                updateCalculation().catch(console.error);
            });
        }

        // Add real-time validation for modal event name input
        const modalEventNameInput = document.getElementById('modalDeadlineName');
        if (modalEventNameInput) {
            modalEventNameInput.addEventListener('input', function () {
                const validation = validateEventName(this.value);
                if (!validation.valid && this.value.length > 0) {
                    // Show validation error for non-empty invalid input
                    showValidationError(this, validation.error);
                } else {
                    // Clear any existing errors
                    clearValidationError(this);
                }
            });

            modalEventNameInput.addEventListener('paste', function (e) {
                // Validate pasted content after a short delay
                setTimeout(() => {
                    const validation = validateEventName(this.value);
                    if (!validation.valid && this.value.length > 0) {
                        showValidationError(this, validation.error);
                        // Replace content with sanitized version
                        this.value = validation.sanitized;
                    } else {
                        clearValidationError(this);
                    }
                }, 10);
            });
        }

        // If we loaded from URL and have an event name, populate the modal input
        if (window.permalinkEventName) {
            // We'll set this when the modal opens
        }

        if (settingsBtn && settingsPanel) {
            const setSettingsPanelState = (isOpen, { restoreFocus } = {}) => {
                settingsPanel.classList.toggle('show', isOpen);
                settingsBtn.setAttribute('aria-expanded', String(isOpen));
                settingsPanel.setAttribute('aria-hidden', String(!isOpen));
                if (isOpen) {
                    const focusTarget = settingsPanel.querySelector('select, input, button, [tabindex]:not([tabindex="-1"])');
                    if (focusTarget) {
                        focusTarget.focus();
                    }
                } else if (restoreFocus) {
                    settingsBtn.focus();
                }
            };

            setSettingsPanelState(false);

            settingsBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                const isOpen = settingsPanel.classList.contains('show');
                setSettingsPanelState(!isOpen, { restoreFocus: isOpen });
            });

            document.addEventListener('click', function (e) {
                if (!settingsPanel.contains(e.target) && e.target !== settingsBtn) {
                    setSettingsPanelState(false);
                }
            });

            document.addEventListener('keydown', function (e) {
                if (e.key === 'Escape' && settingsPanel.classList.contains('show')) {
                    setSettingsPanelState(false, { restoreFocus: true });
                }
            });
        }

        // Populate footer and other UI elements from strings
        populateUIFromStrings();

        // Initial calculation
        updateCalculation().catch(console.error);
    });

    /**
     * Populate visible UI text and links from the global `appStrings` object.
     *
     * Reads localized strings from `appStrings` and updates footer content, source links,
     * modal placeholders, and small helper texts in the DOM. No-op when `appStrings` is not available.
     */
    function populateUIFromStrings() {
        if (!appStrings) return;

        // Populate footer
        const footer = document.getElementById('footer-content');
        if (footer && appStrings.footer) {
            const disclaimerDiv = document.createElement('div');
            disclaimerDiv.className = 'footer-disclaimer';

            const disclaimerTitle = document.createElement('p');
            disclaimerTitle.className = 'footer-disclaimer-title';
            disclaimerTitle.textContent = appStrings.footer.disclaimer;
            disclaimerDiv.appendChild(disclaimerTitle);

            const disclaimerText = document.createElement('p');
            disclaimerText.className = 'footer-disclaimer-text';
            const regulationLink = '<a href="https://eur-lex.europa.eu/eli/reg/1971/1182/oj" target="_blank" rel="noopener">' + appStrings.footer.regulationTitle + '</a>';
            disclaimerText.innerHTML = `This calculator applies ${regulationLink} for educational purposes only. It is not legal advice and should not be relied upon as such.`;
            disclaimerDiv.appendChild(disclaimerText);

            footer.appendChild(disclaimerDiv);

            // Regulation title
            const regulationTitle = document.createElement('p');
            regulationTitle.textContent = appStrings.footer.regulationTitle;
            // footer.appendChild(regulationTitle);

            // Holiday data sources
            const sourcesDetails = document.createElement('details');
            sourcesDetails.className = 'footer-sources';

            const sourcesSummary = document.createElement('summary');
            sourcesSummary.textContent = 'All sources';
            sourcesDetails.appendChild(sourcesSummary);

            const currentYearSources = document.createElement('div');
            currentYearSources.className = 'footer-sources-current';

            const currentSourcesTitle = document.createElement('p');
            currentSourcesTitle.innerHTML = `<strong>${appStrings.footer.holidayDataSources}</strong>`;
            currentYearSources.appendChild(currentSourcesTitle);

            const currentYearList = document.createElement('ul');

            const sourcesList = document.createElement('ul');

            // Member states source
            const memberStatesLi = document.createElement('li');
            const memberStatesLink = '<a href="https://eur-lex.europa.eu/eli/C/2024/7517/oj/eng" target="_blank" rel="noopener">OJ C, C/2024/7517, 20.12.2024, ELI: http://data.europa.eu/eli/C/2024/7517/oj</a>, <a href="https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=OJ:C_202590113" target="_blank" rel="noopener">corrigendum for Poland, C/2025/90113, 22.12.2025</a>';
            memberStatesLi.innerHTML = interpolateString(appStrings.footer.memberStatesSource, { sourceLink: memberStatesLink });
            sourcesList.appendChild(memberStatesLi);

            const memberStates2026Li = document.createElement('li');
            const memberStates2026LinkEl = document.createElement('a');
            memberStates2026LinkEl.href = "http://data.europa.eu/eli/C/2025/6771/oj";
            memberStates2026LinkEl.target = "_blank";
            memberStates2026LinkEl.rel = "noopener";
            memberStates2026LinkEl.textContent = "Public holidays 2026, PUB/2025/1503, OJ C, C/2025/6771, 22.12.2025, ELI: http://data.europa.eu/eli/C/2025/6771/oj (BG, ES, CS, DA, DE, ET, EL, EN, FR, GA, HR, IT, LV, LT, HU, MT, NL, PL, PT, RO, SK, SL, FI, SV)";

            const memberStates2026Template = appStrings.footer.memberStates2026Source || '{sourceLink}';
            const memberStates2026TextParts = memberStates2026Template.split('{sourceLink}');
            memberStates2026Li.append(memberStates2026TextParts[0]);
            memberStates2026Li.append(memberStates2026LinkEl);
            if (memberStates2026TextParts[1]) {
                memberStates2026Li.append(memberStates2026TextParts[1]);
            }
            currentYearList.appendChild(memberStates2026Li.cloneNode(true));

            const memberStates2027Li = document.createElement('li');
            const memberStates2027Link = '<a href="https://eur-lex.europa.eu/eli/C/2026/6571/oj/eng" target="_blank" rel="noopener">Public holidays 2027, PUB/2026/1447, OJ C, C/2026/6571, 11.12.2026, ELI: http://data.europa.eu/eli/C/2026/6571/oj</a>';
            memberStates2027Li.innerHTML = interpolateString(appStrings.footer.memberStates2027Source, { sourceLink: memberStates2027Link });
            currentYearList.appendChild(memberStates2027Li);

            // EP source
            const epLi = document.createElement('li');
            const epLink = '<a href="https://www.europarl.europa.eu/traineeships/welcomePack/holidays-2025_en.pdf" target="_blank" rel="noopener">European Parliament Official Notice: Public holidays and office closing days during 2025, Luxembourg, 25 July 2024 (accessed 06.06.2025)</a>';
            epLi.innerHTML = interpolateString(appStrings.footer.epSource, { sourceLink: epLink });
            sourcesList.appendChild(epLi);

            const ep2026Li = document.createElement('li');
            const ep2026LinkEl = document.createElement('a');
            ep2026LinkEl.href = "https://www.europarl.europa.eu/traineeships/welcomePack/holidays-2026_en.pdf";
            ep2026LinkEl.target = "_blank";
            ep2026LinkEl.rel = "noopener";
            ep2026LinkEl.textContent = "European Parliament Official Notice: Public holidays and office closing days during 2026, Luxembourg, 10 October 2025 (accessed 20.12.2025)";

            const textParts = appStrings.footer.ep2026Source.split('{sourceLink}');
            ep2026Li.append(textParts[0]);
            ep2026Li.append(ep2026LinkEl);
            if (textParts[1]) {
                ep2026Li.append(textParts[1]);
            }
            currentYearList.appendChild(ep2026Li.cloneNode(true));

            // EP 2027 source (Brussels calendar)
            const ep2027Li = document.createElement('li');
            const ep2027Link = '<a href="https://www.europarl.europa.eu/traineeships/welcomePack/holidays-2027_en.pdf" target="_blank" rel="noopener">European Parliament Official Notice: Public holidays and office closing days during 2027, Luxembourg, 2 July 2026 (accessed 29.09.2026)</a>';
            ep2027Li.innerHTML = interpolateString(appStrings.footer.ep2027Source, { sourceLink: ep2027Link });
            currentYearList.appendChild(ep2027Li);

            // EC source
            const ecLi = document.createElement('li');
            const ecLink = '<a href="https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=OJ:C_202402219" target="_blank" rel="noopener">OJ C, C/2024/2219, 22.3.2024, ELI: http://data.europa.eu/eli/C/2024/2219/oj</a>';
            ecLi.innerHTML = interpolateString(appStrings.footer.ecSource, { sourceLink: ecLink });
            sourcesList.appendChild(ecLi);

            // EC 2026 source
            const ec2026Li = document.createElement('li');
            const ec2026Link = '<a href="https://eur-lex.europa.eu/eli/C/2025/4103/oj" target="_blank" rel="noopener">OJ C, C/2025/4103, 24.7.2025, ELI: http://data.europa.eu/eli/C/2025/4103/oj</a>';
            ec2026Li.innerHTML = interpolateString(appStrings.footer.ec2026Source, { sourceLink: ec2026Link });
            currentYearList.appendChild(ec2026Li.cloneNode(true));

            // EC 2027 source
            const ec2027Li = document.createElement('li');
            const ec2027Link = '<a href="https://eur-lex.europa.eu/eli/C/2025/4102/oj/eng" target="_blank" rel="noopener">OJ C, C/2025/4102, 24.7.2025, ELI: http://data.europa.eu/eli/C/2025/4102/oj</a>';
            ec2027Li.innerHTML = interpolateString(appStrings.footer.ec2027Source, { sourceLink: ec2027Link });
            currentYearList.appendChild(ec2027Li.cloneNode(true));

            // EC 2028 source
            const ec2028Li = document.createElement('li');
            const ec2028Link = '<a href="https://eur-lex.europa.eu/eli/C/2026/3802/oj/eng" target="_blank" rel="noopener">OJ C, C/2026/3802, 14.7.2026, ELI: http://data.europa.eu/eli/C/2026/3802/oj</a>';
            ec2028Li.innerHTML = interpolateString(appStrings.footer.ec2028Source, { sourceLink: ec2028Link });
            currentYearList.appendChild(ec2028Li.cloneNode(true));

            currentYearSources.appendChild(currentYearList);
            footer.appendChild(currentYearSources);

            const allSources = document.createElement('div');
            allSources.className = 'footer-sources-all';
            allSources.appendChild(sourcesList);
            sourcesDetails.appendChild(allSources);

            footer.appendChild(sourcesDetails);

            // GitHub link
            const githubP = document.createElement('p');
            githubP.innerHTML = '<a href="https://github.com/bdamokos/eu-time-limit-calculator" target="_blank" rel="noopener">' + appStrings.footer.githubLink + '</a>';
            footer.appendChild(githubP);
        }

        // Update UI placeholders and labels
        const eventTimeHelp = document.querySelector('small');
        if (eventTimeHelp && appStrings.ui?.eventTimeRequired) {
            eventTimeHelp.textContent = appStrings.ui.eventTimeRequired;
        }

        // Update modal placeholders if modal exists
        const modalEventNameInput = document.getElementById('modalDeadlineName');
        if (modalEventNameInput && appStrings.ui?.eventNamePlaceholder) {
            modalEventNameInput.placeholder = appStrings.ui.eventNamePlaceholder;
        }

        const modalEventNameHelp = modalEventNameInput?.parentNode?.querySelector('small');
        if (modalEventNameHelp && appStrings.ui?.eventNameDescription) {
            modalEventNameHelp.textContent = appStrings.ui.eventNameDescription;
        }
    }

    /**
     * Read the current form inputs, compute the period based on those inputs, render the calculation result into the page, and update the permalink.
     *
     * Reads the event date, event time, period value, and period type from the form; validates required inputs; constructs the event Date/Time; calls `calculatePeriod` to produce the result; replaces the contents of the `#result` container with the rendered result element; and updates the browser URL to reflect the current form state.
     */
    async function updateCalculation() {
        const eventDate = document.getElementById('eventDate').value;
        const eventTime = document.getElementById('eventTime').value;
        const periodType = document.getElementById('periodType').value;
        const rawPeriod = document.getElementById('periodValue').value;
        const periodValue = Number(rawPeriod);

        // Validate inputs
        if (!eventDate || !rawPeriod) {
            return;
        }

        // Validate time input for hour-based calculations
        if (periodType === 'hours' && !eventTime) {
            return;
        }

        // Create event date/time
        const eventDateTime = createEventDateTime(eventDate, eventTime);
        if (!eventDateTime) {
            return;
        }

        const result = await calculatePeriodForForm(eventDateTime, periodValue, periodType);
        if (!result) return;
        const resultContainer = document.getElementById('result');
        resultContainer.replaceChildren(); // Clear previous content safely
        resultContainer.appendChild(createResultElement(result));

        // Update URL to reflect current calculation
        updateUrlFromForm();
    }

} 
