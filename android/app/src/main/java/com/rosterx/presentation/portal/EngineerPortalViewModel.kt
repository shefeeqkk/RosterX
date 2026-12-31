package com.rosterx.presentation.portal



import androidx.lifecycle.ViewModel

import androidx.lifecycle.viewModelScope

import com.rosterx.data.local.AppThemeMode
import com.rosterx.data.local.UserSessionManager

import com.rosterx.domain.model.*
import com.rosterx.presentation.components.*

import com.rosterx.domain.repository.RosterRepository

import android.app.Activity
import android.content.Context
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.android.lifecycle.HiltViewModel

import kotlinx.coroutines.flow.MutableStateFlow

import kotlinx.coroutines.flow.StateFlow

import kotlinx.coroutines.flow.asStateFlow

import kotlinx.coroutines.launch
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

import java.time.LocalDate
import java.time.YearMonth

import java.util.Locale

import javax.inject.Inject



data class PortalState(

    val isLoading: Boolean = false,

    val isGridLoading: Boolean = false,

    val engineers: List<Engineer> = emptyList(),

    

    // Team browsing must never replace the dashboard or widget's operational roster.
    val teamRoster: Map<String, Map<String, ShiftCode>> = emptyMap(),

    val liveRoster: Map<String, Map<String, ShiftCode>> = emptyMap(),

    val liveRosterMonthKey: String = "",

    val yesterdayRoster: Map<String, Map<String, ShiftCode>> = emptyMap(),

    val nextMonthRoster: Map<String, Map<String, ShiftCode>> = emptyMap(),

    

    // Grid Roster (Independently navigated in Month Roster tab)

    val gridRoster: Map<String, Map<String, ShiftCode>> = emptyMap(),

    val gridRosterMonthKey: String = "",

    val gridLoadError: String? = null,

    val gridYear: Int = LocalDate.now(rosterZone).year,

    val gridMonth: Int = LocalDate.now(rosterZone).monthValue,

    

    val loggedInEngineer: Engineer? = null,

    val selectedDate: LocalDate = LocalDate.now(rosterZone),

    val searchQuery: String = "",

    val errorMessage: String? = null,

    val successMessage: String? = null,

    val isConnected: Boolean = false,

    val isRefreshingHealth: Boolean = false,

    val latencyMs: Long = 0L,

    val clusterName: String = "Cluster0",

    val databaseName: String = "rosterx",

    val currentBaseUrl: String = "",

    val constraints: com.rosterx.domain.model.OperationalConstraints = com.rosterx.domain.model.OperationalConstraints(),

    val notifications: List<com.rosterx.data.remote.NotificationDto> = emptyList(),
    val broadcastTemplates: List<com.rosterx.data.remote.BroadcastTemplateDto> = emptyList(),
    val broadcastHistory: List<com.rosterx.data.remote.NotificationDto> = emptyList(),
    val isSendingBroadcast: Boolean = false,
    val broadcastActionMessage: String? = null,
    val dismissedNotificationIds: Set<String> = emptySet(),

    val isAssistantOpen: Boolean = false,

    val isAssistantThinking: Boolean = false,

    val assistantMessages: List<com.rosterx.presentation.components.AssistantChatMessage> = emptyList(),

    val serverVersion: String = "",

    val credentialTrackers: List<com.rosterx.data.remote.CredentialTrackerDto> = emptyList(),
    val isLoadingCredentials: Boolean = false,
    val credentialsExpiringSoonCount: Int = 0,
    val credentialsExpiredCount: Int = 0,
    val credentialsTotalCount: Int = 0,
    val credentialsActionError: String? = null,
    val credentialTrackerLogs: List<com.rosterx.data.remote.CredentialTrackerLogDto> = emptyList(),
    val isLoadingCredentialLogs: Boolean = false,
    val todayCelebrations: List<com.rosterx.data.remote.TodayCelebrationDto> = emptyList(),
    val dismissedCelebrationIds: Set<String> = emptySet(),

    val myLeaveRequests: List<com.rosterx.data.remote.LeaveRequestDto> = emptyList(),
    val teamApprovedLeaves: List<com.rosterx.data.remote.LeaveRequestDto> = emptyList(),
    val teamApprovedLeavesMonth: String = "",
    val isLoadingTeamLeaves: Boolean = false,
    val leaveApprovedDays: Int = 0,
    val leaveRemainingDays: Int? = 14,
    val leaveAnnualQuota: Int = 14,
    val leaveActiveCount: Int = 0,
    val leaveCappingEnabled: Boolean = true,
    val isLoadingLeave: Boolean = false,
    val eligibleLeavePartners: List<com.rosterx.domain.model.EligibleSwapPartner> = emptyList(),
    val isLoadingPartners: Boolean = false,
    val adminPendingLeaveRequests: List<com.rosterx.data.remote.LeaveRequestDto> = emptyList(),
    val adminHistoricalLeaveRequests: List<com.rosterx.data.remote.LeaveRequestDto> = emptyList(),
    val adminPendingLeaveCount: Int = 0,
    val isLoadingAdminLeave: Boolean = false
)



@HiltViewModel
class EngineerPortalViewModel @Inject constructor(
    private val repository: RosterRepository,
    private val sessionManager: UserSessionManager,
    val analyticsManager: com.rosterx.analytics.AnalyticsManager,
    val googlePasswordManager: com.rosterx.data.auth.GooglePasswordManagerHelper,
    @ApplicationContext private val context: Context
) : ViewModel() {



    private val _state = MutableStateFlow(PortalState(currentBaseUrl = sessionManager.getBaseUrl()))
    private val rosterCache = mutableMapOf<String, Map<String, Map<String, ShiftCode>>>()
    private var gridFetchJob: kotlinx.coroutines.Job? = null
    private var liveFetchJob: kotlinx.coroutines.Job? = null


    val state: StateFlow<PortalState> = _state.asStateFlow()



    init {
        observeSession()
        loadData()
    }



    fun checkConnection() {
        refreshDiagnostics()
    }

    fun refreshDiagnostics() {
        viewModelScope.launch {
            _state.value = _state.value.copy(isRefreshingHealth = true)
            val startTime = System.currentTimeMillis()
            val diag = repository.getServerDiagnostics()
            val elapsed = System.currentTimeMillis() - startTime
            if (elapsed < 450) {
                kotlinx.coroutines.delay(450 - elapsed)
            }
            // Fetch server version from telemetry in parallel
            val serverVer = try {
                val telemetry = repository.getServerTelemetry()
                telemetry.getOrNull()?.version?.let { v ->
                    if (v.isNotBlank()) "v$v" else ""
                } ?: ""
            } catch (e: Exception) { "" }
            _state.value = _state.value.copy(
                isRefreshingHealth = false,
                isConnected = diag.isConnected,
                latencyMs = diag.latencyMs,
                clusterName = diag.cluster.ifBlank { "Cluster0" },
                databaseName = diag.database.ifBlank { "rosterx" },
                currentBaseUrl = sessionManager.getBaseUrl(),
                serverVersion = serverVer
            )
        }
    }



    fun getBaseUrl(): String = sessionManager.getBaseUrl()



    fun saveBaseUrl(url: String) {

        sessionManager.setBaseUrl(url)

        _state.value = _state.value.copy(currentBaseUrl = sessionManager.getBaseUrl())

        checkConnection()

        loadData()

    }



    private fun observeSession() {
        viewModelScope.launch {
            sessionManager.currentUser.collect { user ->
                if (_state.value.loggedInEngineer?.id != user?.id) {
                    val prevUser = _state.value.loggedInEngineer
                    _state.value = _state.value.copy(
                        loggedInEngineer = user,
                        assistantMessages = emptyList(),
                        isAssistantOpen = false,
                        notifications = emptyList(),
                        broadcastHistory = emptyList(),
                        dismissedNotificationIds = emptySet()
                    )
                    if (user != null && prevUser != null) {
                        loadData(forceRefresh = true)
                    }
                } else {
                    _state.value = _state.value.copy(loggedInEngineer = user)
                }
            }
        }
    }



    fun refreshAllData(onComplete: (() -> Unit)? = null) {
        loadData(silent = true, forceRefresh = true, onComplete = onComplete)
    }

    fun loadData(
        silent: Boolean = false,
        forceRefresh: Boolean = false,
        onComplete: (() -> Unit)? = null
    ) {
        viewModelScope.launch {
            try {
                if (forceRefresh) {
                    rosterCache.clear()
                }

                val operationalDate = LocalDate.now(rosterZone)
                val liveMonthKey = String.format(Locale.US, "%d-%02d", operationalDate.year, operationalDate.monthValue)
                val gridMonthKey = String.format(Locale.US, "%d-%02d", _state.value.gridYear, _state.value.gridMonth)
                val nextDate = operationalDate.plusMonths(1)
                val nextMonthKey = String.format(Locale.US, "%d-%02d", nextDate.year, nextDate.monthValue)

                val cachedLive = if (forceRefresh) null else rosterCache[liveMonthKey]
                val cachedGrid = if (forceRefresh) null else rosterCache[gridMonthKey]
                val cachedNext = if (forceRefresh) null else rosterCache[nextMonthKey]

                if (cachedLive != null && _state.value.engineers.isNotEmpty()) {
                    val gridMatchesLive = gridMonthKey == liveMonthKey
                    val appliedGrid = if (gridMatchesLive) cachedLive else cachedGrid
                    val appliedGridKey = if (appliedGrid != null) gridMonthKey else _state.value.gridRosterMonthKey
                    _state.value = _state.value.copy(
                        liveRoster = cachedLive,
                        liveRosterMonthKey = liveMonthKey,
                        nextMonthRoster = cachedNext ?: emptyMap(),
                        gridRoster = appliedGrid ?: _state.value.gridRoster,
                        gridRosterMonthKey = appliedGridKey,
                        isLoading = false
                    )
                } else if (!silent) {
                    _state.value = _state.value.copy(isLoading = true, errorMessage = null)
                }

            // --- PHASE 1: DASHBOARD ESSENTIALS (PARALLEL CONCURRENT FETCH) ---
            val (engineersResult, meResult, liveRosterResult) = coroutineScope {
                val engDeferred = async { repository.getEngineers() }
                val meDeferred = async { repository.getCurrentUser() }
                val liveRosterDeferred = async { repository.getRoster(liveMonthKey) }
                Triple(engDeferred.await(), meDeferred.await(), liveRosterDeferred.await())
            }

            // If connection failed immediately, abort loading logic to clear spinner faster
            if (engineersResult.isFailure) {
                val errorMsg = engineersResult.exceptionOrNull()?.message ?: "Failed to connect to backend server."
                if (errorMsg.contains("Authentication required", ignoreCase = true) || errorMsg.contains("401", ignoreCase = true)) {
                    sessionManager.clearSession()
                }
                _state.value = _state.value.copy(
                    isLoading = false,
                    isConnected = false,
                    errorMessage = errorMsg
                )
                onComplete?.invoke()
                return@launch
            }

            val engineers = engineersResult.getOrElse { emptyList() }

            // 1.1 Refresh authoritative logged-in user profile from /api/auth/me
            var current = if (meResult.isSuccess) {
                val me = meResult.getOrNull()
                if (me != null) {
                    _state.value = _state.value.copy(loggedInEngineer = me)
                    me
                } else {
                    _state.value.loggedInEngineer
                }
            } else {
                _state.value.loggedInEngineer
            }

            // Merge details (like defaultWeeklyOffs) into loggedInEngineer
            if (current != null && engineers.isNotEmpty()) {
                val fullProfile = engineers.find { 
                    it.username.equals(current.username, ignoreCase = true) ||
                    it.id.equals(current.id, ignoreCase = true) ||
                    it.name.equals(current.name, ignoreCase = true)
                }
                if (fullProfile != null) {
                    val mergedUser = current.copy(
                        name = if (fullProfile.name.isNotBlank()) fullProfile.name else current.name,
                        fullName = if (fullProfile.fullName?.isNotBlank() == true) fullProfile.fullName else current.fullName,
                        defaultWeeklyOffs = if (fullProfile.defaultWeeklyOffs.isNotEmpty()) fullProfile.defaultWeeklyOffs else current.defaultWeeklyOffs,
                        email = if (fullProfile.email.isNotBlank()) fullProfile.email else current.email,
                        phone = if (!fullProfile.phone.contains("*") && fullProfile.phone.isNotBlank()) fullProfile.phone else current.phone,
                        joinDate = if (fullProfile.joinDate.isNotBlank()) fullProfile.joinDate else current.joinDate,
                        birthday = if (!fullProfile.birthday.isNullOrBlank()) fullProfile.birthday else current.birthday,
                        profilePicture = fullProfile.profilePicture
                    )
                    sessionManager.setCurrentUser(mergedUser)
                    _state.value = _state.value.copy(loggedInEngineer = mergedUser)
                }
            }

            // 2. Load the operational roster for today
            val liveRosterMap = mutableMapOf<String, Map<String, ShiftCode>>()
            if (liveRosterResult.isSuccess) {
                val rawRoster = liveRosterResult.getOrNull() ?: emptyMap()
                rawRoster.forEach { (engId, daysMap) ->
                    val shiftMap = mutableMapOf<String, ShiftCode>()
                    daysMap.forEach { (day, shiftStr) ->
                        if (shiftStr.isNotBlank()) shiftMap[day] = ShiftCode.fromString(shiftStr)
                    }
                    liveRosterMap[engId] = shiftMap
                }
                rosterCache[liveMonthKey] = liveRosterMap
            }

            // Resolve yesterday's roster to handle overnight Night Shift (NS) rollovers (00:00 - 07:30 AM)
            val yesterdayDate = operationalDate.minusDays(1)
            val yesterdayMonthKey = String.format(Locale.US, "%d-%02d", yesterdayDate.year, yesterdayDate.monthValue)
            val effectiveLive = if (liveRosterResult.isSuccess) liveRosterMap else (rosterCache[liveMonthKey] ?: emptyMap())
            val yesterdayRosterMap = if (yesterdayMonthKey == liveMonthKey) {
                effectiveLive
            } else {
                rosterCache[yesterdayMonthKey] ?: emptyMap()
            }

            // --- PHASE 1 COMPLETE: DISMISS LOADING SPINNER AND SHOW DASHBOARD INSTANTLY ---
            if (operationalDate != LocalDate.now(rosterZone)) {
                onComplete?.invoke()
                return@launch
            }
            val activeGridKey = String.format(Locale.US, "%d-%02d", _state.value.gridYear, _state.value.gridMonth)
            val shouldUpdateGrid = gridMonthKey == activeGridKey && gridMonthKey == liveMonthKey && liveRosterResult.isSuccess

            _state.value = _state.value.copy(
                isLoading = false,
                engineers = engineers,
                liveRoster = effectiveLive,
                liveRosterMonthKey = liveMonthKey,
                yesterdayRoster = yesterdayRosterMap,
                nextMonthRoster = cachedNext ?: emptyMap(),
                gridRoster = if (shouldUpdateGrid) effectiveLive else _state.value.gridRoster,
                gridRosterMonthKey = if (shouldUpdateGrid) gridMonthKey else _state.value.gridRosterMonthKey,
                isGridLoading = if (shouldUpdateGrid) false else _state.value.isGridLoading,
                gridLoadError = if (shouldUpdateGrid) null else _state.value.gridLoadError,
                isConnected = true,
                errorMessage = null
            )

            val selectedKey = YearMonth.from(_state.value.selectedDate).toString()
            if (selectedKey != liveMonthKey) loadTeamRoster(selectedKey)
            onComplete?.invoke()

            // --- PHASE 2: BACKGROUND AUTO-PREFETCH (NON-BLOCKING) ---
            prefetchSecondaryData(
                liveMonthKey = liveMonthKey,
                gridMonthKey = gridMonthKey,
                yesterdayMonthKey = yesterdayMonthKey,
                nextMonthKey = nextMonthKey,
                effectiveLive = effectiveLive,
                engineers = engineers
            )
        } catch (e: Exception) {
            _state.value = _state.value.copy(
                isLoading = false,
                errorMessage = e.message ?: "Failed to load dashboard data."
            )
            onComplete?.invoke()
        }
    }
}

    private fun prefetchSecondaryData(
        liveMonthKey: String,
        gridMonthKey: String,
        yesterdayMonthKey: String,
        nextMonthKey: String = "",
        effectiveLive: Map<String, Map<String, ShiftCode>>,
        engineers: List<Engineer>
    ) {
        viewModelScope.launch {
            try {
                // 1. Grid Roster (if different from liveMonthKey)
                var fetchedGridRosterMap: Map<String, Map<String, ShiftCode>>? = null
                if (gridMonthKey != liveMonthKey && !rosterCache.containsKey(gridMonthKey)) {
                    val gridRes = repository.getRoster(gridMonthKey)
                    if (gridRes.isSuccess) {
                        val rawRoster = gridRes.getOrNull() ?: emptyMap()
                        val map = mutableMapOf<String, Map<String, ShiftCode>>()
                        rawRoster.forEach { (engId, daysMap) ->
                            val shiftMap = mutableMapOf<String, ShiftCode>()
                            daysMap.forEach { (day, shiftStr) ->
                                if (shiftStr.isNotBlank()) shiftMap[day] = ShiftCode.fromString(shiftStr)
                            }
                            map[engId] = shiftMap
                        }
                        rosterCache[gridMonthKey] = map
                        fetchedGridRosterMap = map
                    }
                }

                // 2. Overnight Yesterday Roster (if needed and across month boundary)
                var resolvedYesterday = _state.value.yesterdayRoster
                if (yesterdayMonthKey != liveMonthKey && resolvedYesterday.isEmpty()) {
                    val prevResult = repository.getRoster(yesterdayMonthKey)
                    if (prevResult.isSuccess) {
                        val raw = prevResult.getOrNull() ?: emptyMap()
                        val prevMap = mutableMapOf<String, Map<String, ShiftCode>>()
                        raw.forEach { (engId, daysMap) ->
                            val shiftMap = mutableMapOf<String, ShiftCode>()
                            daysMap.forEach { (day, shiftStr) ->
                                if (shiftStr.isNotBlank()) shiftMap[day] = ShiftCode.fromString(shiftStr)
                            }
                            prevMap[engId] = shiftMap
                        }
                        rosterCache[yesterdayMonthKey] = prevMap
                        resolvedYesterday = prevMap
                    }
                }

                // 2b. Next Month Roster (for cross-month tomorrow shift, widget & next duty countdown)
                var resolvedNext = _state.value.nextMonthRoster
                val resolvedNextKey = nextMonthKey.ifBlank {
                    val nextDate = LocalDate.now(rosterZone).plusMonths(1)
                    String.format(Locale.US, "%d-%02d", nextDate.year, nextDate.monthValue)
                }
                if (resolvedNext.isEmpty() || !rosterCache.containsKey(resolvedNextKey)) {
                    val nextRes = repository.getRoster(resolvedNextKey)
                    if (nextRes.isSuccess) {
                        val raw = nextRes.getOrNull() ?: emptyMap()
                        val nextMap = mutableMapOf<String, Map<String, ShiftCode>>()
                        raw.forEach { (engId, daysMap) ->
                            val shiftMap = mutableMapOf<String, ShiftCode>()
                            daysMap.forEach { (day, shiftStr) ->
                                if (shiftStr.isNotBlank()) shiftMap[day] = ShiftCode.fromString(shiftStr)
                            }
                            nextMap[engId] = shiftMap
                        }
                        rosterCache[resolvedNextKey] = nextMap
                        resolvedNext = nextMap
                    }
                }

                // 3. Notifications & Constraints
                val notifs = repository.getNotifications().getOrElse { emptyList() }
                val savedDismissed = sessionManager.getDismissedNotifications()
                val loadedConstraints = repository.getConstraints().getOrDefault(com.rosterx.domain.model.OperationalConstraints())

                val currentRole = _state.value.loggedInEngineer?.role
                val isManagementUser = _state.value.loggedInEngineer?.isManagementAccount == true ||
                    currentRole == com.rosterx.domain.model.EngineerRole.ADMIN ||
                    currentRole == com.rosterx.domain.model.EngineerRole.MANAGER

                val prevNotifs = _state.value.notifications
                val prevIds = prevNotifs.mapNotNull { it.id }.toSet()
                if (!isManagementUser && prevIds.isNotEmpty()) {
                    val newIncoming = notifs.filter { n ->
                        val nid = n.id ?: ""
                        nid.isNotBlank() && nid !in prevIds && nid !in savedDismissed
                    }
                    if (newIncoming.isNotEmpty()) {
                        try {
                            com.rosterx.util.RosterXSoundManager.playNotificationChime(context)
                        } catch (_: Exception) {}
                    }
                }

                val displayNotifs = if (isManagementUser) emptyList() else notifs

                // 4. Server Diagnostics
                val diag = repository.getServerDiagnostics()

                if (liveMonthKey != YearMonth.now(rosterZone).toString()) return@launch
                val activeGridKeyNow = String.format(Locale.US, "%d-%02d", _state.value.gridYear, _state.value.gridMonth)
                val shouldApplyPrefetchedGrid = fetchedGridRosterMap != null && gridMonthKey == activeGridKeyNow

                _state.value = _state.value.copy(
                    gridRoster = if (shouldApplyPrefetchedGrid) fetchedGridRosterMap!! else _state.value.gridRoster,
                    gridRosterMonthKey = if (shouldApplyPrefetchedGrid) gridMonthKey else _state.value.gridRosterMonthKey,
                    isGridLoading = if (shouldApplyPrefetchedGrid) false else _state.value.isGridLoading,
                    gridLoadError = if (shouldApplyPrefetchedGrid) null else _state.value.gridLoadError,
                    yesterdayRoster = resolvedYesterday,
                    nextMonthRoster = resolvedNext,
                    constraints = loadedConstraints,
                    notifications = displayNotifs,
                    broadcastHistory = notifs,
                    dismissedNotificationIds = savedDismissed,
                    clusterName = diag.cluster.ifBlank { "Cluster0" },
                    databaseName = diag.database.ifBlank { "rosterx" },
                    latencyMs = diag.latencyMs
                )

                if (isManagementUser && _state.value.broadcastTemplates.isEmpty()) {
                    loadBroadcastTemplates()
                }

                loadCredentialTrackers(silent = true)
                loadTodayCelebrations()
                loadLeaveRequests(silent = true)
                if (isManagementUser) {
                    loadAdminLeaveQueue(silent = true)
                }

                // 5. Auto-sync Home Screen App Widget with latest duty assignments
                val currentEng = _state.value.loggedInEngineer
                if (currentEng != null) {
                    syncWidgetAssignments(currentEng, engineers, effectiveLive, resolvedYesterday, resolvedNext, liveMonthKey)
                }

                // 6. Telemetry & server version
                refreshDiagnostics()
            } catch (e: Exception) {
                // Secondary prefetch error is non-fatal; dashboard remains interactive
            }
        }
    }

    private fun syncWidgetAssignments(
        currentEng: Engineer,
        engineers: List<Engineer>,
        effectiveLive: Map<String, Map<String, ShiftCode>>,
        yesterdayRosterMap: Map<String, Map<String, ShiftCode>>,
        nextMonthRosterMap: Map<String, Map<String, ShiftCode>> = emptyMap(),
        liveMonthKey: String
    ) {
        try {
            val today = LocalDate.now(rosterZone)
            val todayDayStr = today.dayOfMonth.toString()
            val yesterday = today.minusDays(1)
            val yesterdayDayStr = yesterday.dayOfMonth.toString()
            val activeEngineers = engineers.filter { it.isEligibleForShiftRoster(today) }
            val nowTime = java.time.LocalTime.now(rosterZone)
            val nowMin = nowTime.hour * 60 + nowTime.minute
            val isPostMidnightMorning = nowMin < 450 // 00:00 to 07:30 AM

            val onDutyItems = mutableListOf<com.rosterx.widget.WidgetDutyItem>()
            val restItems = mutableListOf<com.rosterx.widget.WidgetDutyItem>()
            val overnightActiveEngNames = mutableSetOf<String>()

            // 1. Overnight Shift Rollover: If between 00:00 and 07:30 AM, yesterday's NS engineer is actively on duty!
            if (isPostMidnightMorning) {
                activeEngineers.forEach { eng ->
                    val yShiftMap = findShiftMap(eng, yesterdayRosterMap)
                    val yShift = yShiftMap?.get(yesterdayDayStr) ?: com.rosterx.domain.model.ShiftCode.OFF
                    val yCode = yShift.code.uppercase()
                    if (yCode == "NS") {
                        overnightActiveEngNames.add(eng.name.lowercase())
                        overnightActiveEngNames.add(eng.id.lowercase())
                        overnightActiveEngNames.add(eng.username.lowercase())
                        onDutyItems.add(
                            com.rosterx.widget.WidgetDutyItem(
                                engineerName = eng.fullName.takeIf { it.isNotBlank() } ?: eng.name,
                                shiftCode = "NS",
                                shiftName = "Night Shift",
                                timing = "09:00 PM – 07:30 AM (+1)",
                                bgHex = yShift.bgColorHex.ifBlank { "#020617" },
                                textHex = yShift.textColorHex.ifBlank { "#FFFFFF" },
                                isActiveNow = true,
                                itemType = com.rosterx.widget.WidgetDutyItem.TYPE_DUTY
                            )
                        )
                    }
                }
            }

            // 2. Add today's scheduled engineers
            activeEngineers.forEach { eng ->
                val isOvernightActive = eng.name.lowercase() in overnightActiveEngNames ||
                        eng.id.lowercase() in overnightActiveEngNames ||
                        eng.username.lowercase() in overnightActiveEngNames

                val shiftMap = findShiftMap(eng, effectiveLive)
                val shift = shiftMap?.get(todayDayStr) ?: return@forEach
                val code = shift.code.uppercase()

                val isRest = RosterWindow.isRest(code)
                if (!isRest) {
                    val meta = com.rosterx.widget.RosterXAppWidgetProvider.resolveMeta(code)
                    val isActive = when (code) {
                        "FS" -> nowMin in 450..990
                        "FG" -> nowMin in 510..1050
                        "G"  -> nowMin in 570..1110
                        "SG" -> nowMin in 660..1200
                        "SS" -> nowMin in 780..1320
                        "NS" -> nowMin >= 1260 // Today's NS is only active after 21:00 PM tonight!
                        else -> false
                    }

                    // Avoid duplicate if already added as active overnight NS engineer
                    val alreadyAdded = onDutyItems.any {
                        it.engineerName.equals(eng.name, ignoreCase = true) ||
                        (eng.fullName.isNotBlank() && it.engineerName.equals(eng.fullName, ignoreCase = true))
                    }
                    if (!alreadyAdded) {
                        onDutyItems.add(
                            com.rosterx.widget.WidgetDutyItem(
                                engineerName = eng.fullName.takeIf { it.isNotBlank() } ?: eng.name,
                                shiftCode = code,
                                shiftName = meta.name,
                                timing = meta.timing,
                                bgHex = shift.bgColorHex,
                                textHex = shift.textColorHex,
                                isActiveNow = isActive,
                                itemType = com.rosterx.widget.WidgetDutyItem.TYPE_DUTY
                            )
                        )
                    }
                } else {
                    // If they are actively on duty overnight, do not add to restItems!
                    if (!isOvernightActive) {
                        val restDesc = when {
                            code.startsWith("SW") -> "Swap Off"
                            code == "L" -> "Approved Leave"
                            else -> "Scheduled Rest"
                        }
                        restItems.add(
                            com.rosterx.widget.WidgetDutyItem(
                                engineerName = eng.fullName.takeIf { it.isNotBlank() } ?: eng.name,
                                shiftCode = code,
                                shiftName = restDesc,
                                timing = "Rest Day",
                                bgHex = shift.bgColorHex.ifBlank { "#FEF3C7" },
                                textHex = shift.textColorHex.ifBlank { "#92400E" },
                                isActiveNow = false,
                                itemType = com.rosterx.widget.WidgetDutyItem.TYPE_REST
                            )
                        )
                    }
                }
            }

            // Sort On Duty: Active overnight NS engineer first (-180 min), then by shift start time
            fun shiftStartMin(item: com.rosterx.widget.WidgetDutyItem): Int {
                if (item.isActiveNow && item.shiftCode == "NS" && isPostMidnightMorning) return -180
                return when (item.shiftCode) {
                    "FS" -> 450
                    "FG" -> 510
                    "G"  -> 570
                    "SG" -> 660
                    "SS" -> 780
                    "NS" -> 1260
                    else -> 9999
                }
            }
            onDutyItems.sortBy { shiftStartMin(it) }

            val finalWidgetList = mutableListOf<com.rosterx.widget.WidgetDutyItem>()
            if (onDutyItems.isNotEmpty()) {
                finalWidgetList.add(
                    com.rosterx.widget.WidgetDutyItem(
                        itemType = com.rosterx.widget.WidgetDutyItem.TYPE_HEADER,
                        sectionTitle = "⚡ ON DUTY",
                        sectionCount = if (onDutyItems.size == 1) "1 Engineer" else "${onDutyItems.size} Engineers"
                    )
                )
                finalWidgetList.addAll(onDutyItems)
            }

            if (restItems.isNotEmpty()) {
                finalWidgetList.add(
                    com.rosterx.widget.WidgetDutyItem(
                        itemType = com.rosterx.widget.WidgetDutyItem.TYPE_HEADER,
                        sectionTitle = "☕ REST & LEAVE",
                        sectionCount = if (restItems.size == 1) "1 Engineer" else "${restItems.size} Engineers"
                    )
                )
                finalWidgetList.addAll(restItems)
            }

            val dateFormatted = today.format(java.time.format.DateTimeFormatter.ofPattern("EEE, MMM dd"))
            val summaryStr = "Total on Duty: ${onDutyItems.size} Engineers | Rest: ${restItems.size} Engineers"

            val fullStringRoster = effectiveLive.mapValues { entry ->
                entry.value.mapValues { it.value.code }
            }
            val yesterdayStringRoster = yesterdayRosterMap.mapValues { entry ->
                entry.value.mapValues { it.value.code }
            }

            val isManagerRole = currentEng.role == com.rosterx.domain.model.EngineerRole.MANAGER ||
                                 currentEng.role == com.rosterx.domain.model.EngineerRole.ADMIN

            if (isManagerRole) {
                // 1. Save team duty roster and full dataset for Operations Radar widget
                com.rosterx.widget.RosterXAppWidgetProvider.saveManagerDutyRoster(
                    context = context,
                    managerName = currentEng.fullName.takeIf { it.isNotBlank() } ?: currentEng.name,
                    dateFormatted = dateFormatted,
                    dutyList = finalWidgetList,
                    summaryText = summaryStr,
                    fullRoster = fullStringRoster,
                    yesterdayRoster = yesterdayStringRoster,
                    engineers = activeEngineers,
                    monthKey = liveMonthKey
                )
            } else {
                // 2. Engineer: Save logged-in user's individual shift schedule for Personal widget (Strict Role-Based)
                val engShifts = findShiftMap(currentEng, effectiveLive) ?: emptyMap()
                val nextEngShifts = findShiftMap(currentEng, nextMonthRosterMap) ?: emptyMap()
                if (effectiveLive.isNotEmpty() || yesterdayRosterMap.isNotEmpty() || nextMonthRosterMap.isNotEmpty()) {
                    val stringMap = engShifts.mapValues { it.value.code }
                    val nextStringMap = nextEngShifts.mapValues { it.value.code }
                    com.rosterx.widget.RosterXAppWidgetProvider.saveWidgetData(
                        context = context,
                        engineerName = currentEng.fullName.takeIf { it.isNotBlank() } ?: currentEng.name,
                        shiftsMap = stringMap,
                        monthKey = liveMonthKey,
                        keepManagerMode = false,
                        nextMonthShiftsMap = nextStringMap,
                        previousLast = if (today.dayOfMonth == 1) findShiftMap(currentEng, yesterdayRosterMap)?.get(yesterdayDayStr)?.code else null
                    )
                }
            }
        } catch (_: Exception) {}
    }

    fun onOperationalDayChanged(previous: LocalDate) {
        val today = LocalDate.now(rosterZone)
        val state = _state.value
        val first = today.dayOfMonth == 1
        _state.value = state.copy(
            selectedDate = if (state.selectedDate == previous) today else state.selectedDate,
            teamRoster = if (first) emptyMap() else state.teamRoster,
            yesterdayRoster = state.liveRoster,
            liveRoster = if (first) state.nextMonthRoster else state.liveRoster,
            liveRosterMonthKey = YearMonth.from(today).toString(),
            nextMonthRoster = if (first) emptyMap() else state.nextMonthRoster
        )
        refreshAllData()
    }

    fun resetToCurrentDateAndMonth() {
        gridFetchJob?.cancel()
        liveFetchJob?.cancel()
        val today = LocalDate.now(rosterZone)
        _state.value = _state.value.copy(
            selectedDate = today,
            gridYear = today.year,
            gridMonth = today.monthValue,
            liveRoster = emptyMap(),
            liveRosterMonthKey = "",
            gridRoster = emptyMap(),
            gridRosterMonthKey = "",
            isGridLoading = true,
            gridLoadError = null
        )
        loadData(silent = false)
    }

    fun selectDate(date: LocalDate) {
        val key = YearMonth.from(date).toString()
        val changed = YearMonth.from(_state.value.selectedDate) != YearMonth.from(date)
        _state.value = _state.value.copy(selectedDate = date)
        analyticsManager.logEvent("team_shifts_date_selected", mapOf("date" to date.toString()))
        if (key == _state.value.liveRosterMonthKey) {
            liveFetchJob?.cancel()
        } else if (changed || _state.value.teamRoster.isEmpty()) {
            loadTeamRoster(key)
        }
    }

    private fun loadTeamRoster(key: String) {
        liveFetchJob?.cancel()
        _state.value = _state.value.copy(teamRoster = emptyMap())
        liveFetchJob = viewModelScope.launch {
            val result = repository.getRoster(key)
            if (key != YearMonth.from(_state.value.selectedDate).toString()) return@launch
            val roster = result.getOrNull()?.mapValues { (_, days) ->
                days.filterValues { it.isNotBlank() }.mapValues { ShiftCode.fromString(it.value) }
            } ?: emptyMap()
            _state.value = _state.value.copy(teamRoster = roster)
        }
    }

    fun previousDay() {
        selectDate(_state.value.selectedDate.minusDays(1))
    }

    fun nextDay() {
        selectDate(_state.value.selectedDate.plusDays(1))
    }

    fun previousMonth() {
        gridFetchJob?.cancel()
        var newMonth = _state.value.gridMonth - 1
        var newYear = _state.value.gridYear
        if (newMonth < 1) {
            newMonth = 12
            newYear--
        }
        val gridMonthKey = String.format(Locale.US, "%d-%02d", newYear, newMonth)
        _state.value = _state.value.copy(
            gridYear = newYear,
            gridMonth = newMonth,
            gridRoster = emptyMap(),
            gridRosterMonthKey = "",
            isGridLoading = true,
            gridLoadError = null
        )
        analyticsManager.logEvent("month_roster_changed", mapOf("month_key" to gridMonthKey, "direction" to "prev"))
        loadGridRosterOnly()
    }

    fun nextMonth() {
        gridFetchJob?.cancel()
        var newMonth = _state.value.gridMonth + 1
        var newYear = _state.value.gridYear
        if (newMonth > 12) {
            newMonth = 1
            newYear++
        }
        val gridMonthKey = String.format(Locale.US, "%d-%02d", newYear, newMonth)
        _state.value = _state.value.copy(
            gridYear = newYear,
            gridMonth = newMonth,
            gridRoster = emptyMap(),
            gridRosterMonthKey = "",
            isGridLoading = true,
            gridLoadError = null
        )
        analyticsManager.logEvent("month_roster_changed", mapOf("month_key" to gridMonthKey, "direction" to "next"))
        loadGridRosterOnly()
    }

    fun retryGridLoad() {
        gridFetchJob?.cancel()
        _state.value = _state.value.copy(
            gridRoster = emptyMap(),
            gridRosterMonthKey = "",
            isGridLoading = true,
            gridLoadError = null
        )
        loadGridRosterOnly()
    }

    private fun loadGridRosterOnly() {
        gridFetchJob?.cancel()
        gridFetchJob = viewModelScope.launch {
            val gridMonthKey = String.format(Locale.US, "%d-%02d", _state.value.gridYear, _state.value.gridMonth)
            // Always clear and show skeleton until fresh server data for this exact month arrives
            _state.value = _state.value.copy(
                gridRoster = emptyMap(),
                gridRosterMonthKey = "",
                isGridLoading = true,
                gridLoadError = null
            )

            val gridRosterResult = repository.getRoster(gridMonthKey)

            // Strict race condition guard: ignore if user navigated away while network request was in-flight
            val activeKey = String.format(Locale.US, "%d-%02d", _state.value.gridYear, _state.value.gridMonth)
            if (gridMonthKey != activeKey) {
                return@launch
            }

            if (gridRosterResult.isSuccess) {
                val rawRoster = gridRosterResult.getOrNull() ?: emptyMap()
                val gridRosterMap = mutableMapOf<String, Map<String, ShiftCode>>()
                rawRoster.forEach { (engId, daysMap) ->
                    val shiftMap = mutableMapOf<String, ShiftCode>()
                    daysMap.forEach { (day, shiftStr) ->
                        if (shiftStr.isNotBlank()) shiftMap[day] = ShiftCode.fromString(shiftStr)
                    }
                    gridRosterMap[engId] = shiftMap
                }
                rosterCache[gridMonthKey] = gridRosterMap
                _state.value = _state.value.copy(
                    isGridLoading = false,
                    gridRoster = gridRosterMap,
                    gridRosterMonthKey = gridMonthKey,
                    gridLoadError = null
                )
            } else {
                rosterCache.remove(gridMonthKey)
                _state.value = _state.value.copy(
                    isGridLoading = false,
                    gridRoster = emptyMap(),
                    gridRosterMonthKey = "",
                    gridLoadError = gridRosterResult.exceptionOrNull()?.message ?: "Failed to load roster for $gridMonthKey."
                )
            }
        }
    }

    fun updateSearchQuery(query: String) {
        _state.value = _state.value.copy(searchQuery = query)
    }

    fun changePassword(newPass: String) {
        if (newPass.length < 4) {
            _state.value = _state.value.copy(errorMessage = "Password must be at least 4 characters long.")
            return
        }
        _state.value = _state.value.copy(
            successMessage = "Password updated successfully!",
            errorMessage = null
        )
    }

    fun dismissNotification(id: String) {
        analyticsManager.logEvent("notification_dismissed", mapOf("notification_id" to id))
        sessionManager.dismissNotification(id)
        _state.value = _state.value.copy(
            dismissedNotificationIds = _state.value.dismissedNotificationIds + id
        )
        viewModelScope.launch {
            repository.dismissNotification(id)
        }
    }

    fun clearAllNotifications() {
        analyticsManager.logEvent("notifications_cleared_all")
        val ids = _state.value.notifications.mapIndexed { idx, n -> n.id ?: "notif_$idx" }
        sessionManager.clearAllNotifications(ids)
        _state.value = _state.value.copy(
            dismissedNotificationIds = _state.value.dismissedNotificationIds + ids
        )
        viewModelScope.launch {
            repository.dismissNotification("", dismissAll = true)
        }
    }

    fun recordCalendarSync(month: String, count: Int, target: String) {
        analyticsManager.logEvent("calendar_sync_recorded", mapOf("month" to month, "count" to count))
        viewModelScope.launch {
            repository.recordCalendarSync(month, count, target)
        }
    }

    fun clearCalendarSync(month: String) {
        analyticsManager.logEvent("calendar_sync_cleared", mapOf("month" to month))
        viewModelScope.launch {
            repository.clearCalendarSync(month)
        }
    }

    fun syncDeviceCalendarAccounts(calendars: List<com.rosterx.util.DeviceCalendar>) {
        viewModelScope.launch {
            val mapped = calendars.map { cal ->
                mapOf(
                    "id" to cal.id.toString(),
                    "name" to cal.displayName,
                    "account_name" to cal.accountName,
                    "account_type" to cal.accountType,
                    "is_primary" to cal.isPrimary,
                    "color" to String.format(java.util.Locale.US, "#%06X", (0xFFFFFF and cal.color))
                )
            }
            repository.saveCalendarAccounts(mapped)
        }
    }

    fun loadBroadcastTemplates() {
        viewModelScope.launch {
            repository.getBroadcastTemplates().onSuccess { tpls ->
                _state.value = _state.value.copy(broadcastTemplates = tpls)
            }
        }
    }

    fun saveBroadcastTemplate(name: String, title: String, message: String, priority: String, onComplete: (Boolean, String) -> Unit = { _, _ -> }) {
        viewModelScope.launch {
            repository.saveBroadcastTemplate(name, title, message, priority)
                .onSuccess {
                    loadBroadcastTemplates()
                    onComplete(true, "Template saved successfully")
                }
                .onFailure { e ->
                    onComplete(false, e.message ?: "Failed to save template")
                }
        }
    }

    fun deleteBroadcastTemplate(id: String, onComplete: (Boolean, String) -> Unit = { _, _ -> }) {
        viewModelScope.launch {
            repository.deleteBroadcastTemplate(id)
                .onSuccess {
                    loadBroadcastTemplates()
                    onComplete(true, "Template deleted")
                }
                .onFailure { e ->
                    onComplete(false, e.message ?: "Failed to delete template")
                }
        }
    }

    fun loadBroadcastHistory() {
        viewModelScope.launch {
            repository.getNotifications().onSuccess { notifs ->
                _state.value = _state.value.copy(broadcastHistory = notifs)
            }
            loadBroadcastTemplates()
        }
    }

    fun sendBroadcast(
        title: String,
        message: String,
        target: Any,
        priority: String,
        sendEmail: Boolean,
        sendInApp: Boolean = true,
        sendPush: Boolean = true,
        onComplete: (Boolean, String) -> Unit = { _, _ -> }
    ) {
        viewModelScope.launch {
            _state.value = _state.value.copy(isSendingBroadcast = true)
            val user = _state.value.loggedInEngineer
            val isAdmin = user?.role == com.rosterx.domain.model.EngineerRole.ADMIN
            val prefix = if (isAdmin) "Admin" else "Manager"
            val name = user?.name ?: user?.username ?: "Operations"
            val senderSig = "$prefix ($name)"

            val result = repository.sendNotification(
                title = title,
                message = message,
                target = target,
                priority = priority,
                sendEmail = sendEmail,
                sendInApp = sendInApp,
                sendPush = sendPush,
                sender = senderSig
            )
            result.onSuccess { resp ->
                _state.value = _state.value.copy(
                    isSendingBroadcast = false,
                    broadcastActionMessage = resp.message ?: "Broadcast dispatched successfully"
                )
                repository.getNotifications().onSuccess { allNotifs ->
                    _state.value = _state.value.copy(broadcastHistory = allNotifs)
                }
                onComplete(true, resp.message ?: "Broadcast sent successfully")
            }.onFailure { err ->
                _state.value = _state.value.copy(
                    isSendingBroadcast = false,
                    broadcastActionMessage = "Failed: ${err.message}"
                )
                onComplete(false, err.message ?: "Failed to dispatch broadcast")
            }
        }
    }

    fun retractBroadcast(
        notificationId: String,
        onComplete: (Boolean, String) -> Unit = { _, _ -> }
    ) {
        viewModelScope.launch {
            val result = repository.retractNotification(notificationId)
            result.onSuccess {
                repository.getNotifications().onSuccess { allNotifs ->
                    _state.value = _state.value.copy(broadcastHistory = allNotifs)
                }
                onComplete(true, "Broadcast retracted successfully")
            }.onFailure { err ->
                onComplete(false, err.message ?: "Failed to retract broadcast")
            }
        }
    }

    fun logout() {
        val fcmToken = sessionManager.getFcmToken()
        if (!fcmToken.isNullOrBlank()) {
            viewModelScope.launch(kotlinx.coroutines.Dispatchers.IO) {
                try {
                    repository.unregisterFcmToken(fcmToken)
                } catch (_: Exception) {}
            }
        }
        _state.value = _state.value.copy(
            loggedInEngineer = null,
            assistantMessages = emptyList(),
            isAssistantOpen = false,
            notifications = emptyList(),
            broadcastHistory = emptyList(),
            dismissedNotificationIds = emptySet(),
            errorMessage = null
        )
        sessionManager.clearSession()
    }

    fun clearAssistantChat() {
        val engName = (_state.value.loggedInEngineer?.name ?: "Engineer").toProperCase()
        val welcomeMsg = listOf(
            com.rosterx.presentation.components.AssistantChatMessage(
                id = "init",
                role = "assistant",
                text = "### 🤖 RosterX Operations Assistant\n\nHello **$engName**! I have real-time visibility into the NOC roster, shift schedules, and duty handovers.\n\nAsk me anything like:\n- *\"Who all are in shift now?\"*\n- *\"When is my next night shift?\"*\n- *\"What is my shift today?\"*",
                timestamp = java.time.LocalTime.now().format(java.time.format.DateTimeFormatter.ofPattern("HH:mm"))
            )
        )
        _state.value = _state.value.copy(assistantMessages = welcomeMsg)
    }

    fun openAssistant() {
        val msgs = if (_state.value.assistantMessages.isEmpty()) {
            val engName = (_state.value.loggedInEngineer?.name ?: "Engineer").toProperCase()
            listOf(
                com.rosterx.presentation.components.AssistantChatMessage(
                    id = "init",
                    role = "assistant",
                    text = "### 🤖 RosterX Operations Assistant\n\nHello **$engName**! I have real-time visibility into the NOC roster, shift schedules, and duty handovers.\n\nAsk me anything like:\n- *\"Who all are in shift now?\"*\n- *\"When is my next night shift?\"*\n- *\"What is my shift today?\"*",
                    timestamp = java.time.LocalTime.now().format(java.time.format.DateTimeFormatter.ofPattern("HH:mm"))
                )
            )
        } else _state.value.assistantMessages

        _state.value = _state.value.copy(isAssistantOpen = true, assistantMessages = msgs)
    }

    fun closeAssistant() {
        _state.value = _state.value.copy(isAssistantOpen = false)
    }

    fun sendAssistantMessage(prompt: String) {
        val q = prompt.trim()
        if (q.isBlank() || _state.value.isAssistantThinking) return

        val nowTime = java.time.LocalTime.now().format(java.time.format.DateTimeFormatter.ofPattern("HH:mm"))
        val userMsg = com.rosterx.presentation.components.AssistantChatMessage(
            id = "user_${System.currentTimeMillis()}",
            role = "user",
            text = q,
            timestamp = nowTime
        )
        _state.value = _state.value.copy(
            assistantMessages = _state.value.assistantMessages + userMsg,
            isAssistantThinking = true
        )

        viewModelScope.launch {
            val eng = _state.value.loggedInEngineer
            val userMap = eng?.let {
                mapOf<String, Any?>(
                    "id" to it.id,
                    "name" to it.name,
                    "username" to it.username,
                    "role" to it.role.name.lowercase()
                )
            }
            val history = _state.value.assistantMessages.takeLast(8).map {
                mapOf("role" to it.role, "text" to it.text)
            }
            val targetMonth = String.format(java.util.Locale.US, "%04d-%02d", _state.value.gridYear, _state.value.gridMonth)
            val res = repository.queryAssistant(q, userMap, history, targetMonth)
            val botText = res.getOrNull()?.reply ?: res.exceptionOrNull()?.message ?: "Unable to complete assistant request."
            val botMsg = com.rosterx.presentation.components.AssistantChatMessage(
                id = "bot_${System.currentTimeMillis()}",
                role = "assistant",
                text = botText,
                timestamp = java.time.LocalTime.now().format(java.time.format.DateTimeFormatter.ofPattern("HH:mm"))
            )
            _state.value = _state.value.copy(
                assistantMessages = _state.value.assistantMessages + botMsg,
                isAssistantThinking = false
            )
        }
    }

    fun setThemeMode(mode: AppThemeMode) {
        analyticsManager.logEvent("theme_mode_changed", mapOf("mode" to mode.name))
        sessionManager.setThemeMode(mode)
    }

    fun setThemePaletteId(paletteId: String) {
        analyticsManager.logEvent("theme_palette_changed", mapOf("palette" to paletteId))
        sessionManager.setThemePaletteId(paletteId)
    }

    fun updateUserProfile(
        name: String,
        phone: String,
        email: String,
        joinDate: String,
        birthday: String,
        profilePicture: String?,
        currentPassword: String?,
        newPassword: String?,
        targetUsername: String? = null,
        onResult: ((Boolean, String?) -> Unit)? = null
    ) {
        viewModelScope.launch {
            _state.value = _state.value.copy(isLoading = true)
            val res = repository.updateUserProfile(
                name = name.takeIf { it.isNotBlank() },
                phone = phone,
                email = email,
                joinDate = joinDate,
                birthday = birthday,
                profilePicture = profilePicture,
                currentPassword = currentPassword?.takeIf { it.isNotBlank() },
                newPassword = newPassword?.takeIf { it.isNotBlank() },
                username = targetUsername
            )
            if (res.isSuccess) {
                val updatedEng = res.getOrNull()
                val loggedIn = _state.value.loggedInEngineer
                if (updatedEng != null && loggedIn != null && (targetUsername.isNullOrBlank() || targetUsername.equals(loggedIn.username, ignoreCase = true))) {
                    sessionManager.setCurrentUser(updatedEng)
                    _state.value = _state.value.copy(loggedInEngineer = updatedEng)
                }
                if (updatedEng != null) {
                    val updatedEngineers = _state.value.engineers.map { eng ->
                        if (eng.username.equals(updatedEng.username, ignoreCase = true)) updatedEng else eng
                    }
                    _state.value = _state.value.copy(engineers = updatedEngineers, isLoading = false, successMessage = "Profile updated successfully")
                } else {
                    _state.value = _state.value.copy(isLoading = false, successMessage = "Profile updated successfully")
                }
                analyticsManager.logEvent("profile_updated", mapOf(
                    "has_photo_change" to (profilePicture != null),
                    "has_password_change" to (!newPassword.isNullOrBlank()),
                    "target_user" to (targetUsername ?: loggedIn?.username ?: "")
                ))
                onResult?.invoke(true, null)
            } else {
                val err = res.exceptionOrNull()?.message ?: "Failed to update profile"
                _state.value = _state.value.copy(isLoading = false, errorMessage = err)
                onResult?.invoke(false, err)
            }
        }
    }

    fun saveGpmCredentials(activity: Activity, username: String, password: String) {
        googlePasswordManager.invalidateSavedCredentials(username)
        viewModelScope.launch {
            googlePasswordManager.saveCredentials(activity, username, password)
        }
    }

    fun uploadProfilePicture(base64Image: String, targetUsername: String? = null, onResult: ((Boolean, String?) -> Unit)? = null) {
        viewModelScope.launch {
            _state.value = _state.value.copy(isLoading = true)
            val res = repository.updateProfilePicture(targetUsername, base64Image)
            if (res.isSuccess) {
                val newPic = res.getOrNull()
                val loggedIn = _state.value.loggedInEngineer
                if (loggedIn != null && (targetUsername.isNullOrBlank() || targetUsername.equals(loggedIn.username, ignoreCase = true))) {
                    sessionManager.updateCurrentUserProfilePicture(newPic)
                    val updated = loggedIn.copy(profilePicture = newPic)
                    _state.value = _state.value.copy(loggedInEngineer = updated)
                }
                val updatedEngineers = _state.value.engineers.map { eng ->
                    if (targetUsername.isNullOrBlank() && eng.username.equals(loggedIn?.username, ignoreCase = true)) {
                        eng.copy(profilePicture = newPic)
                    } else if (eng.username.equals(targetUsername, ignoreCase = true)) {
                        eng.copy(profilePicture = newPic)
                    } else {
                        eng
                    }
                }
                _state.value = _state.value.copy(engineers = updatedEngineers, isLoading = false)
                onResult?.invoke(true, null)
            } else {
                _state.value = _state.value.copy(isLoading = false)
                onResult?.invoke(false, res.exceptionOrNull()?.message ?: "Upload failed")
            }
        }
    }

    fun removeProfilePicture(targetUsername: String? = null, onResult: ((Boolean, String?) -> Unit)? = null) {
        uploadProfilePicture("", targetUsername, onResult)
    }

    fun updateProfileName(newName: String, targetUsername: String? = null, onResult: ((Boolean, String?) -> Unit)? = null) {
        viewModelScope.launch {
            _state.value = _state.value.copy(isLoading = true)
            val res = repository.updateProfileName(newName, targetUsername)
            if (res.isSuccess) {
                val updatedName = res.getOrNull() ?: newName
                val loggedIn = _state.value.loggedInEngineer
                if (loggedIn != null && (targetUsername.isNullOrBlank() || targetUsername.equals(loggedIn.username, ignoreCase = true))) {
                    val updated = loggedIn.copy(name = updatedName)
                    _state.value = _state.value.copy(loggedInEngineer = updated)
                }
                val updatedEngineers = _state.value.engineers.map { eng ->
                    if (targetUsername.isNullOrBlank() && eng.username.equals(loggedIn?.username, ignoreCase = true)) {
                        eng.copy(name = updatedName)
                    } else if (eng.username.equals(targetUsername, ignoreCase = true)) {
                        eng.copy(name = updatedName)
                    } else {
                        eng
                    }
                }
                _state.value = _state.value.copy(engineers = updatedEngineers, isLoading = false)
                onResult?.invoke(true, null)
            } else {
                _state.value = _state.value.copy(isLoading = false)
                val err = res.exceptionOrNull()?.message ?: "Failed to update profile name"
                onResult?.invoke(false, err)
            }
        }
    }

    private fun findShiftMap(
        eng: com.rosterx.domain.model.Engineer,
        roster: Map<String, Map<String, com.rosterx.domain.model.ShiftCode>>
    ): Map<String, com.rosterx.domain.model.ShiftCode>? {
        roster[eng.username]?.let { return it }
        roster[eng.id]?.let { return it }
        roster[eng.name]?.let { return it }
        if (eng.fullName.isNotBlank()) roster[eng.fullName]?.let { return it }
        roster[eng.name.uppercase()]?.let { return it }
        roster[eng.name.lowercase()]?.let { return it }

        val firstName = eng.name.trim().split(Regex("\\s+")).firstOrNull { it.isNotBlank() } ?: ""
        if (firstName.isNotBlank()) {
            roster[firstName]?.let { return it }
            roster[firstName.uppercase()]?.let { return it }
            roster[firstName.lowercase()]?.let { return it }
        }

        val engLower = eng.name.trim().lowercase()
        val firstLower = firstName.lowercase()
        for ((key, map) in roster) {
            val keyLower = key.trim().lowercase()
            if (keyLower == engLower ||
                (firstLower.isNotBlank() && keyLower == firstLower) ||
                engLower.startsWith(keyLower) ||
                keyLower.startsWith(engLower)) {
                return map
            }
        }
        return null
    }

    private fun String.toProperCase(): String {
        val clean = this.trim()
        if (clean.isBlank()) return clean
        return clean.split(" ")
            .filter { it.isNotBlank() }
            .joinToString(" ") { word ->
                if (word.length == 1) word.uppercase()
                else word.lowercase().replaceFirstChar { it.uppercase() }
            }
    }

    private fun Engineer.isEligibleForShiftRoster(date: LocalDate): Boolean {
        if (this.isManagementAccount) return false
        return status != EngineerStatus.RESIGNED
    }

    fun loadCredentialTrackers(silent: Boolean = false, onComplete: (() -> Unit)? = null) {
        viewModelScope.launch {
            if (!silent) {
                _state.value = _state.value.copy(isLoadingCredentials = true, credentialsActionError = null)
            }
            val res = repository.getCredentialTrackers()
            res.onSuccess { data ->
                _state.value = _state.value.copy(
                    credentialTrackers = data.trackers,
                    credentialsTotalCount = data.totalCount,
                    credentialsExpiringSoonCount = data.expiringSoonCount,
                    credentialsExpiredCount = data.expiredCount,
                    isLoadingCredentials = false,
                    credentialsActionError = null
                )
            }.onFailure { err ->
                _state.value = _state.value.copy(
                    isLoadingCredentials = false,
                    credentialsActionError = err.message
                )
            }
            onComplete?.invoke()
        }
    }

    fun loadCredentialTrackerLogs(silent: Boolean = false) {
        viewModelScope.launch {
            if (!silent) {
                _state.value = _state.value.copy(isLoadingCredentialLogs = true)
            }
            val res = repository.getCredentialTrackerLogs()
            res.onSuccess { logs ->
                _state.value = _state.value.copy(
                    credentialTrackerLogs = logs,
                    isLoadingCredentialLogs = false
                )
            }.onFailure {
                _state.value = _state.value.copy(isLoadingCredentialLogs = false)
            }
        }
    }

    fun createCredentialTracker(
        serverName: String,
        username: String,
        lastUpdatedDate: String,
        validityDays: Int,
        spokespersonEmails: List<String>,
        alertThresholdDays: Int? = 5,
        onSuccess: () -> Unit,
        onError: (String) -> Unit
    ) {
        viewModelScope.launch {
            val req = com.rosterx.data.remote.CreateCredentialTrackerRequest(
                serverName = serverName.trim(),
                username = username.trim(),
                lastUpdatedDate = lastUpdatedDate.trim(),
                validityDays = validityDays,
                alertThresholdDays = alertThresholdDays,
                spokespersonEmails = spokespersonEmails
            )
            val res = repository.createCredentialTracker(req)
            res.onSuccess {
                loadCredentialTrackers(silent = true)
                onSuccess()
            }.onFailure { err ->
                onError(err.message ?: "Failed to create credential tracker")
            }
        }
    }

    fun updateCredentialTracker(
        id: String,
        serverName: String?,
        username: String?,
        lastUpdatedDate: String?,
        validityDays: Int?,
        spokespersonEmails: List<String>?,
        alertThresholdDays: Int? = null,
        onSuccess: () -> Unit,
        onError: (String) -> Unit
    ) {
        viewModelScope.launch {
            val req = com.rosterx.data.remote.UpdateCredentialTrackerRequest(
                serverName = serverName?.trim(),
                username = username?.trim(),
                lastUpdatedDate = lastUpdatedDate?.trim(),
                validityDays = validityDays,
                alertThresholdDays = alertThresholdDays,
                spokespersonEmails = spokespersonEmails
            )
            val res = repository.updateCredentialTracker(id, req)
            res.onSuccess {
                loadCredentialTrackers(silent = true)
                onSuccess()
            }.onFailure { err ->
                onError(err.message ?: "Failed to update credential tracker")
            }
        }
    }

    fun renewCredentialTracker(
        id: String,
        lastUpdatedDate: String? = null,
        alertThresholdDays: Int? = null,
        onSuccess: () -> Unit,
        onError: (String) -> Unit
    ) {
        viewModelScope.launch {
            val res = repository.renewCredentialTracker(id, lastUpdatedDate, alertThresholdDays)
            res.onSuccess {
                loadCredentialTrackers(silent = true)
                onSuccess()
            }.onFailure { err ->
                onError(err.message ?: "Failed to renew credential tracker")
            }
        }
    }

    fun deleteCredentialTracker(
        id: String,
        onSuccess: () -> Unit,
        onError: (String) -> Unit
    ) {
        viewModelScope.launch {
            val res = repository.deleteCredentialTracker(id)
            res.onSuccess {
                loadCredentialTrackers(silent = true)
                onSuccess()
            }.onFailure { err ->
                onError(err.message ?: "Failed to delete credential tracker")
            }
        }
    }

    fun loadTodayCelebrations(silent: Boolean = true) {
        viewModelScope.launch {
            val res = repository.getTodayCelebrations()
            res.onSuccess { list ->
                _state.value = _state.value.copy(todayCelebrations = list)
            }.onFailure { err ->
                android.util.Log.e("EngineerPortalVM", "Failed to load celebrations: ${err.message}")
            }
        }
    }

    fun dismissCelebration(username: String) {
        val current = _state.value.dismissedCelebrationIds.toMutableSet()
        current.add(username)
        _state.value = _state.value.copy(dismissedCelebrationIds = current)
    }

    fun loadLeaveRequests(silent: Boolean = false) {
        viewModelScope.launch {
            if (!silent) _state.value = _state.value.copy(isLoadingLeave = true)
            val res = repository.getMyLeaveRequests()
            res.onSuccess { data ->
                _state.value = _state.value.copy(
                    myLeaveRequests = data.requests ?: emptyList(),
                    leaveApprovedDays = data.approvedLeaveDays,
                    leaveRemainingDays = data.remainingLeaveBalance,
                    leaveAnnualQuota = data.annualQuota ?: _state.value.leaveAnnualQuota,
                    leaveActiveCount = data.activeCount,
                    leaveCappingEnabled = data.cappingEnabled,
                    isLoadingLeave = false
                )
            }.onFailure {
                _state.value = _state.value.copy(isLoadingLeave = false)
            }
        }
    }

    fun loadTeamApprovedLeaves(monthKey: String) {
        viewModelScope.launch {
            _state.value = _state.value.copy(isLoadingTeamLeaves = true, teamApprovedLeavesMonth = monthKey)
            val res = repository.getTeamApprovedLeaves(monthKey)
            res.onSuccess { data ->
                _state.value = _state.value.copy(
                    teamApprovedLeaves = data.requests,
                    teamApprovedLeavesMonth = data.month.ifBlank { monthKey },
                    isLoadingTeamLeaves = false
                )
            }.onFailure {
                _state.value = _state.value.copy(isLoadingTeamLeaves = false)
            }
        }
    }

    fun loadEligibleLeavePartners(date: String) {
        viewModelScope.launch {
            _state.value = _state.value.copy(isLoadingPartners = true)
            val res = repository.getEligibleLeavePartners(date)
            res.onSuccess { list ->
                _state.value = _state.value.copy(eligibleLeavePartners = list, isLoadingPartners = false)
            }.onFailure {
                _state.value = _state.value.copy(isLoadingPartners = false)
            }
        }
    }

    fun loadAdminLeaveQueue(silent: Boolean = false) {
        viewModelScope.launch {
            if (!silent) _state.value = _state.value.copy(isLoadingAdminLeave = true)
            val res = repository.getAdminLeaveQueue()
            res.onSuccess { data ->
                val pending = data.pendingRequests?.takeIf { it.isNotEmpty() }
                    ?: data.allRequests?.filter { it.status.equals("pending", ignoreCase = true) }
                    ?: emptyList()
                val historical = data.historicalRequests?.takeIf { it.isNotEmpty() }
                    ?: data.allRequests?.filter { !it.status.equals("pending", ignoreCase = true) }
                    ?: emptyList()

                _state.value = _state.value.copy(
                    adminPendingLeaveRequests = pending,
                    adminHistoricalLeaveRequests = historical,
                    adminPendingLeaveCount = if (data.pendingCount > 0) data.pendingCount else pending.size,
                    isLoadingAdminLeave = false
                )
            }.onFailure {
                _state.value = _state.value.copy(isLoadingAdminLeave = false)
            }
        }
    }

    fun applyLeaveRequest(
        dates: List<String>,
        reason: String,
        preferredPartner: String,
        onSuccess: (String) -> Unit,
        onError: (String) -> Unit
    ) {
        viewModelScope.launch {
            val res = repository.applyLeaveRequest(dates, reason, preferredPartner)
            res.onSuccess { msg ->
                loadLeaveRequests(silent = true)
                onSuccess(msg)
            }.onFailure { err ->
                onError(err.message ?: "Failed submitting leave request")
            }
        }
    }

    fun submitAdminLeaveAction(
        requestId: String,
        action: String,
        partner: String = "",
        swapCode: String = "",
        note: String = "",
        onSuccess: () -> Unit,
        onError: (String) -> Unit,
        revokeDates: List<String>? = null
    ) {
        viewModelScope.launch {
            val res = repository.submitAdminLeaveAction(requestId, action, partner, swapCode, note, revokeDates)
            res.onSuccess {
                loadAdminLeaveQueue(silent = true)
                refreshAllData()
                onSuccess()
            }.onFailure { err ->
                onError(err.message ?: "Failed to process leave action")
            }
        }
    }

    fun cancelLeaveRequest(
        requestId: String,
        onSuccess: (String) -> Unit,
        onError: (String) -> Unit
    ) {
        viewModelScope.launch {
            val res = repository.cancelLeaveRequest(requestId)
            res.onSuccess { msg ->
                loadLeaveRequests(silent = true)
                loadAdminLeaveQueue(silent = true)
                refreshAllData()
                onSuccess(msg)
            }.onFailure { err ->
                onError(err.message ?: "Failed cancelling leave request")
            }
        }
    }

    fun loadLeaveSettings() {
        viewModelScope.launch {
            val res = repository.getLeaveSettings()
            res.onSuccess { data ->
                _state.value = _state.value.copy(
                    leaveCappingEnabled = data.cappingEnabled,
                    leaveAnnualQuota = data.annualQuota
                )
            }
        }
    }

    fun updateLeaveSettings(
        cappingEnabled: Boolean,
        annualQuota: Int,
        onSuccess: () -> Unit,
        onError: (String) -> Unit
    ) {
        viewModelScope.launch {
            val res = repository.updateLeaveSettings(cappingEnabled, annualQuota)
            res.onSuccess {
                _state.value = _state.value.copy(
                    leaveCappingEnabled = cappingEnabled,
                    leaveAnnualQuota = annualQuota
                )
                loadLeaveRequests(silent = true)
                loadAdminLeaveQueue(silent = true)
                onSuccess()
            }.onFailure { err ->
                onError(err.message ?: "Failed updating leave policy")
            }
        }
    }
}

