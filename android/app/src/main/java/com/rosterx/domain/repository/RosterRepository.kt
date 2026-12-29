package com.rosterx.domain.repository

import com.rosterx.domain.model.Engineer

data class ServerDiagnostics(
    val isConnected: Boolean,
    val cluster: String,
    val database: String,
    val latencyMs: Long,
    val publicUrl: String? = null,
    val apiUrl: String? = null,
    val lanUrl: String? = null,
    val logs: List<String> = emptyList()
)

data class RosterBackup(
    val backupId: String,
    val monthId: String,
    val timestamp: String,
    val createdAtEpoch: Double,
    val publishedBy: String,
    val totalEngineers: Int
)

interface RosterRepository {
    suspend fun login(identifier: String, password: String): Result<Engineer>
    suspend fun getCurrentUser(): Result<Engineer>
    suspend fun sendOtp(identifier: String): Result<String>
    suspend fun verifyOtp(identifier: String, otp: String, newPassword: String): Result<String>
    suspend fun pingServer(): Boolean
    suspend fun getServerInfo(): Result<com.rosterx.data.remote.ServerInfoResponse>
    suspend fun getServerDiagnostics(): ServerDiagnostics
    suspend fun getServerTelemetry(): Result<com.rosterx.data.remote.ServerTelemetryDataDto>
    suspend fun getServerLogs(): List<String>
    suspend fun getEngineers(): Result<List<Engineer>>
    suspend fun syncEngineers(engineers: List<Engineer>): Result<Unit>
    suspend fun deleteEngineer(id: String, name: String, username: String): Result<Unit>
    
    // monthKey format: "2024-11"
    suspend fun getRoster(monthKey: String): Result<Map<String, Map<String, String>>>
    
    suspend fun saveRoster(
        monthKey: String,
        shifts: Map<String, Map<String, String>>
    ): Result<Unit>

    suspend fun getRosterBackups(monthKey: String): Result<List<RosterBackup>>
    suspend fun restoreRosterBackup(backupId: String, monthKey: String): Result<Unit>

    suspend fun getConstraints(): Result<com.rosterx.domain.model.OperationalConstraints>
    suspend fun saveConstraints(constraints: com.rosterx.domain.model.OperationalConstraints): Result<Unit>

    suspend fun getNotifications(): Result<List<com.rosterx.data.remote.NotificationDto>>
    suspend fun sendNotification(
        title: String,
        message: String,
        target: Any,
        priority: String,
        sendEmail: Boolean,
        sendInApp: Boolean = true,
        sendPush: Boolean = true,
        sender: String? = null
    ): Result<com.rosterx.data.remote.SendNotificationResponse>
    suspend fun retractNotification(notificationId: String): Result<Unit>
    suspend fun getBroadcastTemplates(): Result<List<com.rosterx.data.remote.BroadcastTemplateDto>>
    suspend fun saveBroadcastTemplate(name: String, title: String, message: String, priority: String): Result<Unit>
    suspend fun deleteBroadcastTemplate(id: String): Result<Unit>
    suspend fun dismissNotification(notificationId: String, dismissAll: Boolean = false): Result<Unit>
    suspend fun queryAssistant(
        message: String,
        currentUser: Map<String, Any?>? = null,
        history: List<Map<String, String>>? = null,
        targetMonth: String? = null
    ): Result<com.rosterx.data.remote.AssistantChatResponse>
    suspend fun updateProfilePicture(username: String?, base64Image: String?): Result<String?>
    suspend fun updateProfileName(name: String, username: String? = null): Result<String>
    suspend fun updateUserProfile(
        name: String? = null,
        phone: String? = null,
        email: String? = null,
        joinDate: String? = null,
        birthday: String? = null,
        profilePicture: String? = null,
        currentPassword: String? = null,
        newPassword: String? = null,
        username: String? = null
    ): Result<Engineer>
    suspend fun registerFcmToken(token: String): Result<Unit>
    suspend fun unregisterFcmToken(token: String): Result<Unit>

    suspend fun getCredentialTrackers(): Result<com.rosterx.data.remote.CredentialTrackersDataDto>
    suspend fun createCredentialTracker(request: com.rosterx.data.remote.CreateCredentialTrackerRequest): Result<com.rosterx.data.remote.CredentialTrackerDto>
    suspend fun updateCredentialTracker(id: String, request: com.rosterx.data.remote.UpdateCredentialTrackerRequest): Result<com.rosterx.data.remote.CredentialTrackerDto>
    suspend fun renewCredentialTracker(id: String, lastUpdatedDate: String? = null, alertThresholdDays: Int? = null): Result<com.rosterx.data.remote.CredentialTrackerDto>
    suspend fun deleteCredentialTracker(id: String): Result<Unit>
    suspend fun getCredentialTrackerLogs(): Result<List<com.rosterx.data.remote.CredentialTrackerLogDto>>

    suspend fun getTodayCelebrations(): Result<List<com.rosterx.data.remote.TodayCelebrationDto>>

    suspend fun recordCalendarSync(month: String, count: Int, target: String): Result<Unit>
    suspend fun clearCalendarSync(month: String): Result<Unit>
    suspend fun saveCalendarAccounts(accounts: List<Map<String, Any?>>): Result<Unit>

    suspend fun getMyLeaveRequests(): Result<com.rosterx.data.remote.MyLeaveRequestsResponse>
    suspend fun getTeamApprovedLeaves(month: String): Result<com.rosterx.data.remote.TeamApprovedLeavesResponse>
    suspend fun getEligibleLeavePartners(date: String): Result<List<com.rosterx.domain.model.EligibleSwapPartner>>
    suspend fun getAdminLeaveQueue(): Result<com.rosterx.data.remote.AdminLeaveQueueResponse>
    suspend fun applyLeaveRequest(dates: List<String>, reason: String, preferredPartner: String): Result<String>
    suspend fun submitAdminLeaveAction(requestId: String, action: String, partner: String, swapCode: String, note: String, revokeDates: List<String>? = null): Result<Unit>
    suspend fun cancelLeaveRequest(requestId: String): Result<String>
    suspend fun getLeaveSettings(): Result<com.rosterx.data.remote.LeaveSettingsResponse>
    suspend fun updateLeaveSettings(cappingEnabled: Boolean, annualQuota: Int): Result<String>
}


