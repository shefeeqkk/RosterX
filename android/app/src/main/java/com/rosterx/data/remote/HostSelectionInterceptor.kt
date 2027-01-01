package com.rosterx.data.remote

import com.rosterx.data.local.UserSessionManager
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.Interceptor
import okhttp3.Response
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class HostSelectionInterceptor @Inject constructor(
    private val sessionManager: UserSessionManager
) : Interceptor {

    @Throws(IOException::class)
    override fun intercept(chain: Interceptor.Chain): Response {
        var request = chain.request()
        val customBaseUrl = sessionManager.getBaseUrl()

        val reqBuilder = request.newBuilder()

        // Attach device & version telemetry headers
        reqBuilder.header(
            "X-Device-Info",
            "${android.os.Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${android.os.Build.MODEL} (Android ${android.os.Build.VERSION.RELEASE})"
        )
        reqBuilder.header("X-Client-Platform", "Android")
        reqBuilder.header("X-App-Version", com.rosterx.BuildConfig.VERSION_NAME)

        // 1. Attach authorization token if user is authenticated
        val token = sessionManager.getAuthToken()
        if (!token.isNullOrBlank()) {
            reqBuilder.header("Authorization", "Bearer $token")
        }

        // 2. Dynamic host selection
        if (customBaseUrl.isNotBlank()) {
            val newHttpUrl: HttpUrl? = customBaseUrl.toHttpUrlOrNull()
            if (newHttpUrl != null) {
                val updatedUrl = request.url.newBuilder()
                    .scheme(newHttpUrl.scheme)
                    .host(newHttpUrl.host)
                    .port(newHttpUrl.port)
                    .build()
                reqBuilder.url(updatedUrl)
            }
        }

        val response = chain.proceed(reqBuilder.build())
        if (response.code == 401) {
            val path = request.url.encodedPath
            if (!path.contains("/auth/login") && !path.contains("/auth/reset-password")) {
                sessionManager.clearSession()
            }
        }
        return response
    }
}
