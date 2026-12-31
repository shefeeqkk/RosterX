package com.rosterx.presentation.portal

import com.rosterx.domain.model.RosterWindow
import com.rosterx.domain.model.ShiftCode
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.util.Locale

data class PortalTimersData(
    val shiftLabel: String,
    val shiftTime: String,
    val isShiftRunning: Boolean,
    val restLabel: String,
    val restValue: String
)

internal fun computePortalTimers(
    roster: Map<String, ShiftCode>,
    today: LocalDate,
    currentTimeSec: Long,
    isManagement: Boolean = false,
    nextMonthRoster: Map<String, ShiftCode> = emptyMap(),
    previousLast: String? = null
): PortalTimersData {
    if (isManagement) {
        return PortalTimersData(
            shiftLabel = "Operational Duty:",
            shiftTime = "Supervisory Access",
            isShiftRunning = false,
            restLabel = "Schedule Status:",
            restValue = "Non-Roster Operations"
        )
    }

    val schedule = RosterWindow(today, YearMonth.from(today), roster.mapValues { it.value.code },
        nextMonthRoster.mapValues { it.value.code }, previousLast)
    val todayCode = schedule.code(today).orEmpty()

    data class ShiftWindow(val start: Long, val end: Long)
    val windows = mapOf(
        "FS" to ShiftWindow(27000L, 59400L),       // 07:30 - 16:30
        "FG" to ShiftWindow(30600L, 63000L),       // 08:30 - 17:30
        "G"  to ShiftWindow(34200L, 66600L),       // 09:30 - 18:30
        "SG" to ShiftWindow(39600L, 72000L),       // 11:00 - 20:00
        "SS" to ShiftWindow(46800L, 79200L),       // 13:00 - 22:00
        "NS" to ShiftWindow(75600L, 113400L)       // 21:00 - 07:30 (+1)
    )

    fun formatDelta(sec: Long): String {
        val safeSec = sec.coerceAtLeast(0)
        val h = safeSec / 3600
        val m = (safeSec % 3600) / 60
        val s = safeSec % 60
        return String.format(Locale.US, "%02dh %02dm %02ds", h, m, s)
    }

    var shiftLabel = "Next Shift Starts in:"
    var shiftTime = "No upcoming duty scheduled"
    var isRunning = false

    val overnight = schedule.overnight(currentTimeSec)
    val w = windows[if (overnight) "NS" else todayCode]
    if (w != null) {
        val adjCur = if (overnight) currentTimeSec + 86400L else currentTimeSec
        if (adjCur in w.start until w.end) {
            shiftLabel = "Shift Ends in:"
            shiftTime = formatDelta(w.end - adjCur)
            isRunning = true
        } else if (adjCur < w.start) {
            shiftLabel = "Duty Starts in:"
            shiftTime = formatDelta(w.start - adjCur)
        }
    }

    // If duty for today has finished or today is OFF, calculate time until next duty starts
    if (shiftTime == "No upcoming duty scheduled") {
        shiftLabel = "Next Shift:"
        shiftTime = "Pending Roster"
        val daysAhead = schedule.nextDay { it in windows }
        if (daysAhead != null) {
            val nextWin = windows.getValue(schedule.code(today.plusDays(daysAhead.toLong())).orEmpty())
            val secondsUntilMidnight = (86400L - currentTimeSec).coerceAtLeast(0)
            val intermediateSeconds = (daysAhead - 1) * 86400L
            val totalSec = secondsUntilMidnight + intermediateSeconds + nextWin.start
            shiftLabel = "Next Shift Starts in:"
            shiftTime = formatDelta(totalSec)
        }
    }

    // Dynamic Upcoming Rest Day Calculation
    var restLabel = "Next Rest Day:"
    var restValue = "Pending Roster"
    if (RosterWindow.isRest(todayCode)) {
        restLabel = "Rest Day:"
        restValue = "Today (Full Rest)"
    } else {
        val restDaysAway = schedule.nextDay { RosterWindow.isRest(it) }
        val restDateFormatted = restDaysAway?.let {
            today.plusDays(it.toLong()).format(DateTimeFormatter.ofPattern("EEE, MMM dd"))
        }
        if (restDaysAway == 1) {
            restLabel = "Next Rest Day:"
            restValue = "Tomorrow ($restDateFormatted)"
        } else if (restDaysAway == 2) {
            restLabel = "Next Rest Day:"
            restValue = "In 2 Days ($restDateFormatted)"
        } else if (restDaysAway != null) {
            restLabel = "Next Rest Day:"
            restValue = "In $restDaysAway Days ($restDateFormatted)"
        }
    }

    return PortalTimersData(
        shiftLabel = shiftLabel,
        shiftTime = shiftTime,
        isShiftRunning = isRunning,
        restLabel = restLabel,
        restValue = restValue
    )
}
