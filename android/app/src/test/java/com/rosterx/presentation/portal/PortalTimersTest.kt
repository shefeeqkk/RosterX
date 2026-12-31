package com.rosterx.presentation.portal

import com.rosterx.domain.model.RosterWindow
import com.rosterx.domain.model.ShiftCode
import java.time.LocalDate
import java.time.YearMonth
import org.junit.Assert.*
import org.junit.Test

class PortalTimersTest {
    @Test fun dutyAndRestCrossMonthIndependently() {
        for (day in listOf("2026-12-31", "2026-04-30", "2028-02-29")) {
            val today = LocalDate.parse(day)
            val current = mapOf(today.dayOfMonth.toString() to ShiftCode.SG, "1" to ShiftCode.OFF)
            val next = mapOf("1" to ShiftCode.SG, "2" to ShiftCode.OFF)
            val result = computePortalTimers(current, today, 79740, nextMonthRoster = next)
            assertEquals("12h 51m 00s", result.shiftTime)
            assertTrue(result.restValue.startsWith("In 2 Days"))
            val pending = computePortalTimers(current, today, 79740)
            assertEquals("Pending Roster", pending.shiftTime)
            assertEquals("Pending Roster", pending.restValue)
        }
    }

    @Test fun overnightComesFromPreviousDateOnly() {
        val today = LocalDate.parse("2027-01-01")
        val roster = mapOf("1" to ShiftCode.NS)
        assertFalse(computePortalTimers(roster, today, 3600).isShiftRunning)
        val active = computePortalTimers(roster, today, 3600, previousLast = "NS")
        assertTrue(active.isShiftRunning)
        assertEquals("06h 30m 00s", active.shiftTime)
        assertFalse(computePortalTimers(roster, today, 27000, previousLast = "NS").isShiftRunning)
        assertTrue(computePortalTimers(roster, today.plusDays(1), 3600).isShiftRunning)
    }

    @Test fun widgetAdvancesCachedMonthOnce() {
        val today = LocalDate.parse("2027-01-01")
        val window = RosterWindow(today, YearMonth.parse("2026-12"),
            mapOf("1" to "SG", "31" to "NS"), mapOf("1" to "OFF", "2" to "FS"))
        assertEquals("OFF", window.code(today))
        assertTrue(window.overnight(3600))
        assertEquals(1, window.nextDay { it == "FS" })
        assertNull(window.code(today.plusMonths(1)))
        assertNull(window.nextDay { RosterWindow.isRest(it) })
    }
}
