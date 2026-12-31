package com.rosterx.domain.model

import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId

val rosterZone: ZoneId = ZoneId.of("Asia/Kolkata")

/** Day keys only have meaning within their source month. */
class RosterWindow(
    private val today: LocalDate,
    private val month: YearMonth,
    private val current: Map<String, String>,
    private val following: Map<String, String>,
    private val previousLast: String? = null
) {
    fun code(date: LocalDate): String? {
        val day = date.dayOfMonth.toString()
        val raw = when (YearMonth.from(date)) {
            month -> current[day]
            month.plusMonths(1) -> following[day]
            else -> if (date == month.atDay(1).minusDays(1)) previousLast else null
        }
        return raw?.trim()?.uppercase()?.takeIf { it.isNotEmpty() }
    }

    fun overnight(seconds: Long) =
        seconds < 27000L && code(today.minusDays(1)) == "NS"

    fun nextDay(matches: (String) -> Boolean): Int? {
        val last = month.plusMonths(1).atEndOfMonth()
        if (today.isBefore(month.atDay(1))) return null
        val remaining = (last.toEpochDay() - today.toEpochDay()).toInt()
        return (1..remaining).firstOrNull { offset ->
            code(today.plusDays(offset.toLong()))?.let(matches) == true
        }
    }

    companion object {
        private val restCodes = setOf("OFF", "L", "AL", "CO", "SL", "ML")
        fun isRest(code: String) = code.startsWith("SW") || code in restCodes
    }
}
