package com.rosterx.data.repository



import com.google.gson.Gson

import com.rosterx.data.local.UserSessionManager

import com.rosterx.data.remote.*

import com.rosterx.domain.model.Engineer
import com.rosterx.domain.model.EngineerRole
import com.rosterx.domain.model.EngineerStatus
import com.rosterx.domain.model.isManagementAccount

import com.rosterx.domain.repository.RosterRepository

import com.rosterx.domain.repository.ServerDiagnostics

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import retrofit2.HttpException
import android.util.Log
import javax.inject.Inject

import javax.inject.Singleton



@Singleton

class RosterRepositoryImpl @Inject constructor(

    private val apiService: RosterApiService,

    private val sessionManager: UserSessionManager

) : RosterRepository {



    private val gson = Gson()



    override suspend fun login(identifier: String, password: String): Result<Engineer> = withContext(Dispatchers.IO) {

        try {

            val response = apiService.login(LoginRequest(identifier, password))

            if (response.success && response.user != null) {

                if (!response.token.isNullOrBlank()) {

                    sessionManager.setAuthToken(response.token)

                }

                val eng = Engineer(

                    id = response.user.id ?: "",

                    name = response.user.name ?: "",

                    fullName = response.user.full_name ?: response.user.name ?: "",

                    email = response.user.email ?: "",

                    username = response.user.username ?: "",

                    phone = response.user.phone ?: "",

                    role = try { EngineerRole.valueOf((response.user.role ?: "ENGINEER").uppercase()) } catch (e: Exception) { EngineerRole.ENGINEER },

                    status = EngineerStatus.ACTIVE,

                    defaultWeeklyOffs = emptyList(),

                    joinDate = "",

                    profilePicture = response.user.profilePicture

                )

                Result.success(eng)

            } else {

                Result.failure(Exception(response.message ?: "Invalid credentials"))

            }

        } catch (e: HttpException) {

            val errorMsg = parseErrorMessage(e)

            Result.failure(Exception(errorMsg))

        } catch (e: Exception) {

            Result.failure(e)

        }

    }

    override suspend fun getCurrentUser(): Result<Engineer> = withContext(Dispatchers.IO) {
        try {
            val response = apiService.getMe()
            if (response.success && response.user != null) {
                val u = response.user
                val eng = Engineer(
                    id = u.id?.ifBlank { null } ?: u.username ?: "",
                    name = u.name ?: "",
                    fullName = u.full_name ?: u.name ?: "",
                    email = u.email ?: "",
                    username = u.username ?: "",
                    phone = u.phone ?: "",
                    role = try { EngineerRole.valueOf((u.role ?: "ENGINEER").uppercase()) } catch (e: Exception) { EngineerRole.ENGINEER },
                    status = EngineerStatus.ACTIVE,
                    defaultWeeklyOffs = u.defaultWeeklyOffs ?: emptyList(),
                    joinDate = u.joinDate ?: "",
                    profilePicture = u.profilePicture,
                    birthday = u.birthday
                )
                sessionManager.setCurrentUser(eng)
                Result.success(eng)
            } else {
                Result.failure(Exception(response.message ?: "Failed to get current user"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }



    override suspend fun sendOtp(identifier: String): Result<String> = withContext(Dispatchers.IO) {
        try {
            Log.d("ResendAudit", "Initiating sendOtp request for identifier: '$identifier'")
            val response = apiService.sendOtp(SendOtpRequest(identifier))
            Log.d("ResendAudit", "sendOtp response: success=${response.success}, message=${response.message}, deliveredTo=${response.deliveredTo}")
            if (response.success) {
                val dest = response.deliveredTo ?: "registered email"
                Result.success(response.message ?: "Verification code sent to $dest")
            } else {
                Log.e("ResendAudit", "sendOtp rejected: ${response.message}")
                Result.failure(Exception(response.message ?: "Failed to dispatch OTP"))
            }
        } catch (e: HttpException) {
            val errorBody = parseErrorMessage(e)
            Log.e("ResendAudit", "sendOtp HTTP ${e.code()}: $errorBody", e)
            Result.failure(Exception(errorBody))
        } catch (e: Exception) {
            Log.e("ResendAudit", "sendOtp Exception: ${e.message}", e)
            Result.failure(e)
        }
    }

    override suspend fun verifyOtp(identifier: String, otp: String, newPassword: String): Result<String> = withContext(Dispatchers.IO) {
        try {
            Log.d("ResendAudit", "Initiating verifyOtp request for identifier: '$identifier'")
            val response = apiService.verifyOtp(VerifyOtpRequest(identifier, otp, newPassword))
            Log.d("ResendAudit", "verifyOtp response: success=${response.success}, message=${response.message}")
            if (response.success) {
                Result.success(response.message ?: "Password reset successfully!")
            } else {
                Log.e("ResendAudit", "verifyOtp rejected: ${response.message}")
                Result.failure(Exception(response.message ?: "Invalid verification code"))
            }
        } catch (e: HttpException) {
            val errorBody = parseErrorMessage(e)
            Log.e("ResendAudit", "verifyOtp HTTP ${e.code()}: $errorBody", e)
            Result.failure(Exception(errorBody))
        } catch (e: Exception) {
            Log.e("ResendAudit", "verifyOtp Exception: ${e.message}", e)
            Result.failure(e)
        }
    }



    override suspend fun getServerInfo(): Result<com.rosterx.data.remote.ServerInfoResponse> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.getServerInfo()
            Result.success(res)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun pingServer(): Boolean = withContext(Dispatchers.IO) {

        try {

            val response = apiService.pingServer()

            response.success

        } catch (e: Exception) {

            false

        }

    }



    override suspend fun getServerDiagnostics(): ServerDiagnostics = withContext(Dispatchers.IO) {

        try {

            val t0 = System.currentTimeMillis()

            val response = apiService.pingServer()

            val totalRoundtrip = System.currentTimeMillis() - t0

            val latency = response.latencyMs ?: totalRoundtrip

            ServerDiagnostics(

                isConnected = response.success,

                cluster = response.cluster ?: "Cluster0",

                database = response.database ?: "rosterx",

                latencyMs = latency,

                publicUrl = response.publicUrl,

                apiUrl = response.apiUrl,

                lanUrl = response.lanUrl,

                logs = response.logs ?: emptyList()

            )

        } catch (e: Exception) {

            ServerDiagnostics(

                isConnected = false,

                cluster = "Cluster0",

                database = "rosterx",

                latencyMs = 0L,

                logs = listOf("[ERROR] Connection check failed: ${e.localizedMessage ?: "Server unreachable"}")

            )

        }

    }



    override suspend fun getServerLogs(): List<String> = withContext(Dispatchers.IO) {
        try {
            val response = apiService.getServerLogs()
            response.logs ?: emptyList()
        } catch (e: Exception) {
            emptyList()
        }
    }

    override suspend fun getServerTelemetry(): Result<com.rosterx.data.remote.ServerTelemetryDataDto> = withContext(Dispatchers.IO) {
        try {
            val response = apiService.getServerTelemetry()
            if (response.success && response.data != null) {
                Result.success(response.data)
            } else {
                Result.failure(Exception("Telemetry unavailable"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }



    override suspend fun getEngineers(): Result<List<Engineer>> = withContext(Dispatchers.IO) {

        try {

            val response = apiService.getEngineers()

            val list = response.documents ?: response.engineers ?: emptyList()
            if (response.success || list.isNotEmpty()) {
                val mockUsernames = setOf("alexr", "sarahc", "davids", "elenar", "samirp", "hannahk", "marcusv", "danielc", "rachelr", "robertk")
                val domainEngineers = list
                    .map { it.toDomain() }
                    .filter { it.username.lowercase() !in mockUsernames }
                Result.success(domainEngineers)
            } else {

                Result.failure(Exception("Failed to load engineers from server"))

            }

        } catch (e: HttpException) {

            Result.failure(Exception(parseErrorMessage(e)))

        } catch (e: Exception) {

            Result.failure(e)

        }

    }



    override suspend fun syncEngineers(engineers: List<Engineer>): Result<Unit> = withContext(Dispatchers.IO) {

        try {

            val dtoList = engineers.map { it.toDto() }

            val payload = com.rosterx.data.remote.SyncEngineersRequest(dtoList)

            val response = apiService.syncEngineers(payload)

            if (response.success) {

                Result.success(Unit)

            } else {

                Result.failure(Exception("Failed to sync engineers: ${response.message}"))

            }

        } catch (e: HttpException) {

            Result.failure(Exception(parseErrorMessage(e)))

        } catch (e: Exception) {

            Result.failure(e)

        }

    }



    override suspend fun deleteEngineer(id: String, name: String, username: String): Result<Unit> = withContext(Dispatchers.IO) {

        try {

            val payload = com.rosterx.data.remote.DeleteEngineerRequest(id = id, name = name, username = username, engineerId = id)

            val response = apiService.deleteEngineer(payload)

            if (response.success) {

                Result.success(Unit)

            } else {

                Result.failure(Exception(response.message ?: "Failed to delete engineer"))

            }

        } catch (e: HttpException) {

            Result.failure(Exception(parseErrorMessage(e)))

        } catch (e: Exception) {

            Result.failure(e)

        }

    }



    override suspend fun getRoster(monthKey: String): Result<Map<String, Map<String, String>>> = withContext(Dispatchers.IO) {

        try {

            val response = apiService.getRoster(monthKey)

            val doc = response.document ?: response.data

            

            if (doc?.engineers != null) {

                val rosterMap = mutableMapOf<String, Map<String, String>>()

                

                doc.engineers.forEach { engRoster ->

                    val dayMap = mutableMapOf<String, String>()

                    

                    val shiftsElement = engRoster.shifts

                    if (shiftsElement != null) {

                        if (shiftsElement.isJsonArray) {

                            shiftsElement.asJsonArray.forEachIndexed { index, element ->

                                if (!element.isJsonNull) {

                                    dayMap[(index + 1).toString()] = element.asString

                                }

                            }

                        } else if (shiftsElement.isJsonObject) {

                            shiftsElement.asJsonObject.entrySet().forEach { entry ->

                                if (!entry.value.isJsonNull) {

                                    dayMap[entry.key] = entry.value.asString

                                }

                            }

                        }

                    }



                    engRoster.engineerId?.let { if (it.isNotBlank()) rosterMap[it] = dayMap }

                    engRoster.id?.let { if (it.isNotBlank()) rosterMap[it] = dayMap }

                    engRoster.username?.let { if (it.isNotBlank()) {

                        rosterMap[it] = dayMap

                        rosterMap[it.lowercase()] = dayMap

                    }}

                    engRoster.name?.let { name ->

                        if (name.isNotBlank()) {

                            rosterMap[name] = dayMap

                            rosterMap[name.uppercase()] = dayMap

                            rosterMap[name.lowercase()] = dayMap

                            

                            val firstName = name.trim().split(" ")[0]

                            rosterMap[firstName] = dayMap

                            rosterMap[firstName.uppercase()] = dayMap

                            rosterMap[firstName.lowercase()] = dayMap

                        }

                    }

                }

                

                Result.success(rosterMap)

            } else {

                Result.failure(Exception("Roster '$monthKey' not found in database"))

            }

        } catch (e: HttpException) {

            Result.failure(Exception(parseErrorMessage(e)))

        } catch (e: Exception) {

            Result.failure(e)

        }

    }



    override suspend fun saveRoster(monthKey: String, shifts: Map<String, Map<String, String>>): Result<Unit> = withContext(Dispatchers.IO) {

        try {

            val parts = monthKey.split("-")

            val year = parts[0].toInt()

            val month = parts[1].toInt()



            val engineers = getEngineers().getOrNull() ?: emptyList()

            val engineerList = if (engineers.isNotEmpty()) {

                engineers.map { eng ->

                    val canonicalId = eng.username.ifBlank { eng.id }

                    val dayMap = shifts[canonicalId]

                        ?: shifts[canonicalId.lowercase()]

                        ?: shifts[eng.id]

                        ?: shifts[eng.name]

                        ?: shifts[eng.name.uppercase()]

                        ?: shifts[eng.name.lowercase()]

                        ?: emptyMap()

                    EngineerRosterDto(

                        name = eng.name,

                        engineerId = canonicalId,

                        id = canonicalId,

                        username = canonicalId,

                        shifts = gson.toJsonTree(dayMap)

                    )

                }

            } else {

                shifts.map { (engId, dayMap) ->

                    EngineerRosterDto(

                        name = null,

                        engineerId = engId,

                        id = engId,

                        shifts = gson.toJsonTree(dayMap)

                    )

                }

            }



            val payload = RosterDocDto(

                id = monthKey,

                year = year,

                month = month,

                engineers = engineerList

            )

            val response = apiService.saveRoster(payload)

            if (response.success) {

                Result.success(Unit)

            } else {

                Result.failure(Exception("Failed to save roster: ${response.message}"))

            }

        } catch (e: HttpException) {

            Result.failure(Exception(parseErrorMessage(e)))

        } catch (e: Exception) {

            Result.failure(e)

        }

    }



    override suspend fun getRosterBackups(monthKey: String): Result<List<com.rosterx.domain.repository.RosterBackup>> = withContext(Dispatchers.IO) {

        try {

            val response = apiService.getRosterBackups(monthKey)

            if (response.success && response.backups != null) {

                val list = response.backups.map { dto ->

                    com.rosterx.domain.repository.RosterBackup(

                        backupId = dto.backupId,

                        monthId = dto.monthId,

                        timestamp = dto.timestamp ?: "Unknown",

                        createdAtEpoch = dto.createdAtEpoch ?: 0.0,

                        publishedBy = dto.publishedBy ?: "Admin",

                        totalEngineers = dto.totalEngineers ?: 0

                    )

                }

                Result.success(list)

            } else {

                Result.success(emptyList())

            }

        } catch (e: Exception) {

            Result.failure(e)

        }

    }



    override suspend fun restoreRosterBackup(backupId: String, monthKey: String): Result<Unit> = withContext(Dispatchers.IO) {

        try {

            val response = apiService.restoreRosterBackup(RestoreRosterRequest(backupId, monthKey))

            if (response.success) {

                Result.success(Unit)

            } else {

                Result.failure(Exception(response.message ?: "Restore failed"))

            }

        } catch (e: HttpException) {

            Result.failure(Exception(parseErrorMessage(e)))

        } catch (e: Exception) {

            Result.failure(e)

        }

    }



    override suspend fun getConstraints(): Result<com.rosterx.domain.model.OperationalConstraints> = withContext(Dispatchers.IO) {

        try {

            val response = apiService.getConstraints()

            if (response.success && response.constraints != null) {

                Result.success(response.constraints)

            } else {

                Result.failure(Exception("Failed to retrieve operational policy from server"))

            }

        } catch (e: Exception) {

            Result.failure(e)

        }

    }



    override suspend fun saveConstraints(constraints: com.rosterx.domain.model.OperationalConstraints): Result<Unit> = withContext(Dispatchers.IO) {

        try {

            val response = apiService.saveConstraints(constraints)

            if (response.success) {

                Result.success(Unit)

            } else {

                Result.failure(Exception(response.message ?: "Failed to save operational policies"))

            }

        } catch (e: HttpException) {

            Result.failure(Exception(parseErrorMessage(e)))

        } catch (e: Exception) {

            Result.failure(e)

        }

    }



    override suspend fun getNotifications(): Result<List<com.rosterx.data.remote.NotificationDto>> {

        return try {

            val response = apiService.getNotifications()

            if (response.success) {

                Result.success(response.notifications ?: emptyList())

            } else {

                Result.failure(Exception("Failed to load notifications"))

            }

        } catch (e: Exception) {

            Result.failure(e)

        }

    }



    override suspend fun sendNotification(
        title: String,
        message: String,
        target: Any,
        priority: String,
        sendEmail: Boolean,
        sendInApp: Boolean,
        sendPush: Boolean,
        sender: String?
    ): Result<com.rosterx.data.remote.SendNotificationResponse> {
        return try {
            val req = com.rosterx.data.remote.SendNotificationRequest(
                title = title,
                message = message,
                target = target,
                priority = priority,
                sendEmail = sendEmail,
                sendInApp = sendInApp,
                sendPush = sendPush,
                sender = sender
            )
            val response = apiService.sendNotification(req)
            if (response.success) {
                Result.success(response)
            } else {
                Result.failure(Exception(response.message ?: "Failed to dispatch notification"))
            }
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun retractNotification(notificationId: String): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val resp = apiService.retractNotification(mapOf("id" to notificationId))
            if (resp.success) Result.success(Unit)
            else Result.failure(Exception(resp.message ?: "Failed to retract broadcast"))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun getBroadcastTemplates(): Result<List<com.rosterx.data.remote.BroadcastTemplateDto>> = withContext(Dispatchers.IO) {
        try {
            val resp = apiService.getBroadcastTemplates()
            Result.success(resp.templates ?: emptyList())
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun saveBroadcastTemplate(name: String, title: String, message: String, priority: String): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val payload = mapOf(
                "name" to name,
                "title" to title,
                "message" to message,
                "priority" to priority
            )
            val resp = apiService.saveBroadcastTemplate(payload)
            if (resp.success) {
                Result.success(Unit)
            } else {
                Result.failure(Exception(resp.message ?: "Failed to save template"))
            }
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun deleteBroadcastTemplate(id: String): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val resp = apiService.deleteBroadcastTemplate(mapOf("id" to id))
            if (resp.success) {
                Result.success(Unit)
            } else {
                Result.failure(Exception(resp.message ?: "Failed to delete template"))
            }
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun dismissNotification(notificationId: String, dismissAll: Boolean): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val payload = com.rosterx.data.remote.DismissNotificationRequest(
                notificationId = if (!dismissAll) notificationId.ifBlank { null } else null,
                id = if (!dismissAll) notificationId.ifBlank { null } else null,
                all = if (dismissAll) true else null
            )
            val response = apiService.dismissNotification(payload)
            if (response.success) {
                Result.success(Unit)
            } else {
                Result.failure(Exception(response.message ?: "Failed to dismiss notification"))
            }
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    private fun parseErrorMessage(e: HttpException): String {
        return try {
            val errorBody = e.response()?.errorBody()?.string()
            if (!errorBody.isNullOrEmpty()) {
                val errorJson = gson.fromJson(errorBody, Map::class.java)
                val msg = errorJson["message"] as? String
                if (!msg.isNullOrBlank()) {
                    return msg
                }
            }
            when (e.code()) {
                401 -> "Invalid username or password"
                403 -> "Access denied"
                404 -> "Resource not found"
                429 -> "Too many requests. Please wait before retrying."
                500, 502, 503 -> "Server temporarily unavailable. Please try again later."
                else -> "Request failed (${e.code()})"
            }
        } catch (ex: Exception) {
            "Unable to connect to server. Please check your connection."
        }
    }



    // --- Mappers ---



    private fun EngineerDto.toDomain(): Engineer {
        val rawName = fullNameSnake?.takeIf { it.isNotBlank() }
            ?: fullNameCamel?.takeIf { it.isNotBlank() }
            ?: name
            ?: ""
        val resolvedName = rawName.trim().split(" ")
            .filter { it.isNotBlank() }
            .joinToString(" ") { word ->
                if (word.length == 1) word.uppercase()
                else word.lowercase().replaceFirstChar { it.uppercase() }
            }
        val resolvedUsername = username ?: if (resolvedName.isNotBlank()) resolvedName.split(" ")[0].lowercase() else ""
        val resolvedId = id?.ifBlank { null } ?: engineerId?.ifBlank { null } ?: resolvedUsername

        return Engineer(
            id = resolvedId,
            name = resolvedName,
            fullName = resolvedName,
            email = email ?: "",
            username = resolvedUsername,
            phone = phone ?: "",
            role = try { EngineerRole.valueOf((role ?: "ENGINEER").uppercase()) } catch (e: Exception) { EngineerRole.ENGINEER },
            status = try { EngineerStatus.valueOf((status ?: "ACTIVE").uppercase()) } catch (e: Exception) { EngineerStatus.ACTIVE },
            defaultWeeklyOffs = defaultWeeklyOffs ?: emptyList(),
            joinDate = joinDate ?: "",
            resignationDate = resignationDate,
            originalUsername = originalUsername,
            profilePicture = profilePicture,
            birthday = birthday,
            includeInRoster = includeInRoster,
            displayOrder = displayOrder,
            swapCode = swapCode
        )
    }

    private fun Engineer.toDto(): EngineerDto {
        val canonicalId = username.ifBlank { id }
        return EngineerDto(
            id = canonicalId,
            engineerId = canonicalId,
            name = name,
            username = canonicalId,
            email = email,
            phone = phone,
            role = role.name.lowercase(),
            status = status.name.lowercase(),
            defaultWeeklyOffs = defaultWeeklyOffs,
            joinDate = joinDate,
            resignationDate = resignationDate,
            password = password,
            originalUsername = originalUsername,
            profilePicture = profilePicture,
            birthday = birthday,
            includeInRoster = includeInRoster,
            displayOrder = displayOrder,
            swapCode = swapCode
        )
    }

    override suspend fun updateProfilePicture(username: String?, base64Image: String?): Result<String?> = withContext(Dispatchers.IO) {
        try {
            val req = UpdateProfilePictureRequest(username, base64Image)
            val res = apiService.updateProfilePicture(req)
            if (res.success) {
                val current = sessionManager.currentUser.value
                if (current != null && (username.isNullOrBlank() || username.equals(current.username, ignoreCase = true))) {
                    sessionManager.updateCurrentUserProfilePicture(res.profilePicture)
                }
                Result.success(res.profilePicture)
            } else {
                Result.failure(Exception(res.message ?: "Failed to update profile picture"))
            }
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun updateProfileName(name: String, username: String?): Result<String> = withContext(Dispatchers.IO) {
        try {
            val req = com.rosterx.data.remote.UpdateProfileNameRequest(name = name, username = username)
            val res = apiService.updateProfileName(req)
            if (res.success) {
                val updatedName = res.name ?: name
                val current = sessionManager.currentUser.value
                if (current != null && (username.isNullOrBlank() || username.equals(current.username, ignoreCase = true))) {
                    sessionManager.updateCurrentUserName(updatedName)
                }
                Result.success(updatedName)
            } else {
                Result.failure(Exception(res.message ?: "Failed to update profile name"))
            }
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun updateUserProfile(
        name: String?,
        phone: String?,
        email: String?,
        joinDate: String?,
        birthday: String?,
        profilePicture: String?,
        currentPassword: String?,
        newPassword: String?,
        username: String?
    ): Result<Engineer> = withContext(Dispatchers.IO) {
        try {
            val req = com.rosterx.data.remote.UpdateProfileRequest(
                name = name,
                fullName = name,
                username = username,
                phone = phone,
                email = email,
                joinDate = joinDate,
                birthday = birthday,
                profilePicture = profilePicture,
                currentPassword = currentPassword,
                password = newPassword
            )
            val res = apiService.updateProfile(req)
            if (res.success && res.user != null) {
                val domainUser = res.user.toDomain()
                val current = sessionManager.currentUser.value
                if (current != null && (username.isNullOrBlank() || username.equals(current.username, ignoreCase = true))) {
                    sessionManager.setCurrentUser(domainUser)
                }
                Result.success(domainUser)
            } else {
                Result.failure(Exception(res.message ?: "Failed to update profile"))
            }
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun queryAssistant(
        message: String,
        currentUser: Map<String, Any?>?,
        history: List<Map<String, String>>?,
        targetMonth: String?
    ): Result<AssistantChatResponse> = withContext(Dispatchers.IO) {
        try {
            val req = AssistantChatRequest(
                message = message,
                current_user = currentUser,
                platform = "Android App",
                history = history,
                target_month = targetMonth
            )
            val res = apiService.queryAssistant(req)
            if (res.success) {
                Result.success(res)
            } else {
                Result.failure(Exception(res.message ?: res.error ?: "Assistant query failed"))
            }
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun registerFcmToken(token: String): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.registerFcmToken(mapOf("token" to token))
            if (res.success) Result.success(Unit) else Result.failure(Exception(res.message ?: "Failed to register FCM token"))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun unregisterFcmToken(token: String): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.unregisterFcmToken(mapOf("token" to token))
            if (res.success) Result.success(Unit) else Result.failure(Exception(res.message ?: "Failed to unregister FCM token"))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun getCredentialTrackers(): Result<com.rosterx.data.remote.CredentialTrackersDataDto> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.getCredentialTrackers()
            if (res.success && res.data != null) {
                Result.success(res.data)
            } else {
                Result.failure(Exception(res.message ?: "Failed to load credential trackers"))
            }
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun createCredentialTracker(request: com.rosterx.data.remote.CreateCredentialTrackerRequest): Result<com.rosterx.data.remote.CredentialTrackerDto> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.createCredentialTracker(request)
            if (res.success && res.tracker != null) {
                Result.success(res.tracker)
            } else {
                Result.failure(Exception(res.message ?: "Failed to create credential tracker"))
            }
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun updateCredentialTracker(id: String, request: com.rosterx.data.remote.UpdateCredentialTrackerRequest): Result<com.rosterx.data.remote.CredentialTrackerDto> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.updateCredentialTracker(id, request)
            if (res.success && res.tracker != null) {
                Result.success(res.tracker)
            } else {
                Result.failure(Exception(res.message ?: "Failed to update credential tracker"))
            }
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun renewCredentialTracker(id: String, lastUpdatedDate: String?, alertThresholdDays: Int?): Result<com.rosterx.data.remote.CredentialTrackerDto> = withContext(Dispatchers.IO) {
        try {
            val req = com.rosterx.data.remote.RenewCredentialTrackerRequest(lastUpdatedDate, alertThresholdDays)
            val res = apiService.renewCredentialTracker(id, req)
            if (res.success && res.tracker != null) {
                Result.success(res.tracker)
            } else {
                Result.failure(Exception(res.message ?: "Failed to renew credential tracker"))
            }
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun deleteCredentialTracker(id: String): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.deleteCredentialTracker(id)
            if (res.success) {
                Result.success(Unit)
            } else {
                Result.failure(Exception(res.message ?: "Failed to delete credential tracker"))
            }
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun getCredentialTrackerLogs(): Result<List<com.rosterx.data.remote.CredentialTrackerLogDto>> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.getCredentialTrackerLogs()
            if (res.success) {
                Result.success(res.logs)
            } else {
                Result.failure(Exception(res.message ?: "Failed to load credential tracker logs"))
            }
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun getTodayCelebrations(): Result<List<com.rosterx.data.remote.TodayCelebrationDto>> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.getTodayCelebrations()
            if (res.success) {
                Result.success(res.celebrations)
            } else {
                Result.failure(Exception("Failed to load today's celebrations"))
            }
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun recordCalendarSync(month: String, count: Int, target: String): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.saveCalendarSyncStatus(
                com.rosterx.data.remote.CalendarSyncRequest(
                    month = month,
                    count = count,
                    target = target,
                    synced = true
                )
            )
            if (res.success) Result.success(Unit) else Result.failure(Exception(res.message ?: "Failed to save calendar sync"))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun clearCalendarSync(month: String): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.clearCalendarSyncStatus(
                com.rosterx.data.remote.CalendarSyncClearRequest(
                    month = month.ifBlank { null },
                    all = month.isBlank()
                )
            )
            if (res.success) Result.success(Unit) else Result.failure(Exception(res.message ?: "Failed to clear calendar sync"))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun saveCalendarAccounts(accounts: List<Map<String, Any?>>): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.saveCalendarAccounts(mapOf("calendar_accounts" to accounts))
            if (res.success) Result.success(Unit) else Result.failure(Exception(res.message ?: "Failed to save calendar accounts"))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun getMyLeaveRequests(): Result<com.rosterx.data.remote.MyLeaveRequestsResponse> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.getMyLeaveRequests()
            if (res.success) Result.success(res) else Result.failure(Exception(res.message ?: "Failed loading leave requests"))
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun getTeamApprovedLeaves(month: String): Result<com.rosterx.data.remote.TeamApprovedLeavesResponse> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.getTeamApprovedLeaves(month)
            if (res.success) Result.success(res) else Result.failure(Exception(res.message ?: "Failed loading team approved leaves"))
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun getEligibleLeavePartners(date: String): Result<List<com.rosterx.domain.model.EligibleSwapPartner>> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.getEligibleLeavePartners(date)
            if (res.success) {
                val list = res.partners.map {
                    com.rosterx.domain.model.EligibleSwapPartner(
                        username = it.username,
                        name = it.name,
                        profilePicture = it.profilePicture,
                        shift = it.shift,
                        isOff = it.isOff
                    )
                }
                Result.success(list)
            } else {
                Result.failure(Exception(res.message ?: "Failed loading eligible partners"))
            }
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun getAdminLeaveQueue(): Result<com.rosterx.data.remote.AdminLeaveQueueResponse> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.getAdminLeaveQueue()
            if (res.success) Result.success(res) else Result.failure(Exception(res.message ?: "Failed loading leave queue"))
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun applyLeaveRequest(dates: List<String>, reason: String, preferredPartner: String): Result<String> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.applyLeaveRequest(
                com.rosterx.data.remote.ApplyLeaveRequest(
                    dates = dates,
                    reason = reason,
                    preferredPartner = preferredPartner
                )
            )
            if (res.success) Result.success(res.message ?: "Leave request submitted successfully")
            else Result.failure(Exception(res.message ?: "Failed submitting leave request"))
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun submitAdminLeaveAction(
        requestId: String,
        action: String,
        partner: String,
        swapCode: String,
        note: String,
        revokeDates: List<String>?
    ): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.submitAdminLeaveAction(
                com.rosterx.data.remote.AdminLeaveActionRequest(
                    requestId = requestId,
                    action = action,
                    swapPartner = partner,
                    swapCode = swapCode,
                    adminNote = note,
                    revokeDates = revokeDates
                )
            )
            if (res.success) Result.success(Unit)
            else Result.failure(Exception(res.message ?: "Failed to process leave action"))
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun cancelLeaveRequest(requestId: String): Result<String> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.cancelLeaveRequest(com.rosterx.data.remote.CancelLeaveRequest(requestId))
            if (res.success) Result.success(res.message ?: "Leave request cancelled")
            else Result.failure(Exception(res.message ?: "Failed to cancel leave request"))
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun getLeaveSettings(): Result<com.rosterx.data.remote.LeaveSettingsResponse> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.getLeaveSettings()
            if (res.success) Result.success(res)
            else Result.failure(Exception(res.message ?: "Failed to load leave policy settings"))
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    override suspend fun updateLeaveSettings(cappingEnabled: Boolean, annualQuota: Int): Result<String> = withContext(Dispatchers.IO) {
        try {
            val res = apiService.updateLeaveSettings(com.rosterx.data.remote.UpdateLeaveSettingsRequest(cappingEnabled, annualQuota))
            if (res.success) Result.success(res.message ?: "Leave policy settings updated")
            else Result.failure(Exception(res.message ?: "Failed to update leave policy settings"))
        } catch (e: HttpException) {
            Result.failure(Exception(parseErrorMessage(e)))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
}
