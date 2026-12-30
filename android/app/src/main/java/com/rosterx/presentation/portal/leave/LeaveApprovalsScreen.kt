package com.rosterx.presentation.portal.leave

import android.content.res.Configuration
import androidx.compose.animation.*
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.rosterx.data.remote.LeaveRequestDto
import com.rosterx.domain.model.EligibleSwapPartner
import com.rosterx.presentation.components.NeumorphicCard
import com.rosterx.presentation.components.NeumorphicElevationStyle
import com.rosterx.presentation.portal.PortalState
import com.rosterx.ui.neumorphic.*

import java.time.LocalDate
import java.util.Locale

private fun formatDisplayDateCompact(dateStr: String): String {
    return try {
        val clean = dateStr.trim().take(10)
        val dt = LocalDate.parse(clean)
        val day = String.format(Locale.ENGLISH, "%02d", dt.dayOfMonth)
        val month = dt.month.name.lowercase().replaceFirstChar { it.uppercase() }.take(3)
        "$day $month ${dt.year}"
    } catch (_: Exception) {
        dateStr
    }
}

private fun formatDatesListCompact(dates: List<String>): String {
    if (dates.isEmpty()) return ""
    return dates.joinToString(", ") { formatDisplayDateCompact(it) }
}

private fun formatTimestampCompact(tsStr: String): String {
    if (tsStr.isBlank()) return ""
    return try {
        val clean = tsStr.trim().replace("Z", "").replace("T", " ")
        val parts = clean.split(" ")
        val datePart = parts[0]
        val formattedDate = formatDisplayDateCompact(datePart)
        if (parts.size > 1 && parts[1].isNotBlank()) {
            val timeParts = parts[1].split(":")
            val hour = timeParts[0].toIntOrNull() ?: 0
            val min = timeParts.getOrNull(1)?.toIntOrNull() ?: 0
            val ampm = if (hour >= 12) "PM" else "AM"
            val displayHour = if (hour % 12 == 0) 12 else hour % 12
            "$formattedDate, ${String.format(Locale.ENGLISH, "%02d:%02d %s", displayHour, min, ampm)}"
        } else {
            formattedDate
        }
    } catch (_: Exception) {
        tsStr.take(19)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LeaveApprovalsScreen(
    state: PortalState,
    onBack: () -> Unit,
    onRefresh: () -> Unit,
    onSubmitAction: (requestId: String, action: String, partner: String, swapCode: String, note: String, revokeDates: List<String>?, onSuccess: () -> Unit, onError: (String) -> Unit) -> Unit,
    onFetchPartnersForDate: (String) -> Unit,
    onSaveSettings: ((cappingEnabled: Boolean, annualQuota: Int, onSuccess: () -> Unit, onError: (String) -> Unit) -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    var activeTab by rememberSaveable { mutableIntStateOf(0) } // 0: Pending, 1: History
    val isLandscape = LocalConfiguration.current.orientation == Configuration.ORIENTATION_LANDSCAPE

    // Dialog states
    var swapRequestTarget by remember { mutableStateOf<LeaveRequestDto?>(null) }
    var leaveRequestTarget by remember { mutableStateOf<LeaveRequestDto?>(null) }
    var rejectRequestTarget by remember { mutableStateOf<LeaveRequestDto?>(null) }
    var revokeRequestTarget by remember { mutableStateOf<LeaveRequestDto?>(null) }
    var showSettingsDialog by remember { mutableStateOf(false) }

    var snackbarMessage by remember { mutableStateOf<String?>(null) }
    var isErrorMessage by remember { mutableStateOf(false) }

    // Auto-fetch queue on mount
    LaunchedEffect(Unit) {
        onRefresh()
    }

    Scaffold(
        topBar = {
            Surface(
                color = NeumorphicTokens.Canvas,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    NeumorphicCard(
                        modifier = Modifier
                            .size(36.dp)
                            .clickable(onClick = onBack),
                        shape = CircleShape,
                        style = NeumorphicElevationStyle.RaisedSubtle,
                        surfaceColor = NeumorphicTokens.Surface,
                        contentPadding = 0.dp
                    ) {
                        Box(contentAlignment = Alignment.Center, modifier = Modifier.fillMaxSize()) {
                            Icon(
                                imageVector = Icons.AutoMirrored.Filled.ArrowBack,
                                contentDescription = "Back",
                                tint = NeumorphicTokens.TextMain,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }

                    Spacer(modifier = Modifier.width(12.dp))

                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Leave Approvals",
                            fontSize = 17.sp,
                            fontWeight = FontWeight.Bold,
                            color = NeumorphicTokens.TextMain
                        )
                        Text(
                            text = "Manager review & 1-click approvals queue",
                            fontSize = 11.sp,
                            color = NeumorphicTokens.TextMuted
                        )
                    }

                    // Settings Policy Button
                    NeumorphicCard(
                        modifier = Modifier
                            .size(36.dp)
                            .clickable(onClick = { showSettingsDialog = true }),
                        shape = CircleShape,
                        style = NeumorphicElevationStyle.RaisedSubtle,
                        surfaceColor = NeumorphicTokens.Surface,
                        contentPadding = 0.dp
                    ) {
                        Box(contentAlignment = Alignment.Center, modifier = Modifier.fillMaxSize()) {
                            Icon(
                                imageVector = Icons.Default.Settings,
                                contentDescription = "Policy Settings",
                                tint = NeumorphicTokens.TextMain,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }

                    Spacer(modifier = Modifier.width(8.dp))

                    // Refresh Button
                    NeumorphicCard(
                        modifier = Modifier
                            .size(36.dp)
                            .clickable(onClick = onRefresh),
                        shape = CircleShape,
                        style = NeumorphicElevationStyle.RaisedSubtle,
                        surfaceColor = NeumorphicTokens.Surface,
                        contentPadding = 0.dp
                    ) {
                        Box(contentAlignment = Alignment.Center, modifier = Modifier.fillMaxSize()) {
                            Icon(
                                imageVector = Icons.Default.Refresh,
                                contentDescription = "Refresh",
                                tint = NeumorphicTokens.TextMain,
                                modifier = Modifier.size(20.dp)
                            )
                        }
                    }
                }
            }
        },
        containerColor = NeumorphicTokens.Canvas,
        modifier = modifier.fillMaxSize()
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .padding(horizontal = if (isLandscape) 16.dp else 14.dp)
        ) {
            // Segmented Tab Controls
            Spacer(modifier = Modifier.height(6.dp))
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .neumorphicInset(
                        shape = RoundedCornerShape(24.dp),
                        elevation = NeumorphicTokens.ElevationInsetSubtle
                    )
                    .background(NeumorphicTokens.Surface, RoundedCornerShape(24.dp))
                    .padding(4.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                val pendingCount = state.adminPendingLeaveRequests.size
                val historyCount = state.adminHistoricalLeaveRequests.size

                val tabLabels = listOf(
                    "Pending Queue ($pendingCount)",
                    "Audit History ($historyCount)"
                )

                tabLabels.forEachIndexed { index, title ->
                    val isSelected = activeTab == index
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(20.dp))
                            .background(if (isSelected) NeumorphicTokens.AccentSalmon else Color.Transparent)
                            .clickable { activeTab = index }
                            .padding(vertical = 10.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = title,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (isSelected) Color.White else NeumorphicTokens.TextMuted
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(12.dp))

            // Snackbar feedback banner
            AnimatedVisibility(
                visible = snackbarMessage != null,
                enter = fadeIn() + expandVertically(),
                exit = fadeOut() + shrinkVertically()
            ) {
                Surface(
                    color = if (isErrorMessage) Color(0xFFEF4444).copy(alpha = 0.15f) else Color(0xFF10B981).copy(alpha = 0.15f),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(bottom = 10.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = if (isErrorMessage) Icons.Default.Warning else Icons.Default.CheckCircle,
                            contentDescription = null,
                            tint = if (isErrorMessage) Color(0xFFEF4444) else Color(0xFF10B981),
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(modifier = Modifier.width(10.dp))
                        Text(
                            text = snackbarMessage.orEmpty(),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            color = if (isErrorMessage) Color(0xFFDC2626) else Color(0xFF059669),
                            modifier = Modifier.weight(1f)
                        )
                        IconButton(
                            onClick = { snackbarMessage = null },
                            modifier = Modifier.size(24.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Close,
                                contentDescription = "Dismiss",
                                tint = NeumorphicTokens.TextMuted,
                                modifier = Modifier.size(14.dp)
                            )
                        }
                    }
                }
            }

            // Tab Content
            AnimatedContent(
                targetState = activeTab,
                transitionSpec = {
                    fadeIn() togetherWith fadeOut()
                },
                label = "ApprovalTabContent"
            ) { tab ->
                when (tab) {
                    0 -> PendingQueueTab(
                        state = state,
                        onOpenSwapDialog = { swapRequestTarget = it },
                        onOpenLeaveDialog = { leaveRequestTarget = it },
                        onOpenRejectDialog = { rejectRequestTarget = it }
                    )
                    1 -> AuditHistoryTab(
                        state = state,
                        onRevokeLeave = { revokeRequestTarget = it }
                    )
                }
            }
        }
    }

    // --- DIALOGS ---

    // 1. Swap Approval Dialog
    swapRequestTarget?.let { req ->
        var isSubmitting by remember(req.requestId) { mutableStateOf(false) }
        var dialogError by remember(req.requestId) { mutableStateOf<String?>(null) }
        SwapApprovalDialog(
            request = req,
            eligiblePartners = state.eligibleLeavePartners,
            isLoadingPartners = state.isLoadingPartners,
            isSubmitting = isSubmitting,
            errorMessage = dialogError,
            onDismiss = { if (!isSubmitting) swapRequestTarget = null },
            onFetchPartners = onFetchPartnersForDate,
            onConfirm = { partner, swapCode, note ->
                isSubmitting = true
                dialogError = null
                onSubmitAction(
                    req.requestId,
                    "swap",
                    partner,
                    swapCode,
                    note,
                    null,
                    {
                        isSubmitting = false
                        swapRequestTarget = null
                        snackbarMessage = "Shift swap approved with $partner ($swapCode)!"
                        isErrorMessage = false
                    },
                    { err ->
                        isSubmitting = false
                        dialogError = err
                        snackbarMessage = err
                        isErrorMessage = true
                    }
                )
            }
        )
    }

    // 2. Direct Leave Approval Dialog
    leaveRequestTarget?.let { req ->
        var isSubmitting by remember(req.requestId) { mutableStateOf(false) }
        var dialogError by remember(req.requestId) { mutableStateOf<String?>(null) }
        LeaveApprovalConfirmDialog(
            request = req,
            isSubmitting = isSubmitting,
            errorMessage = dialogError,
            onDismiss = { if (!isSubmitting) leaveRequestTarget = null },
            onConfirm = { note ->
                isSubmitting = true
                dialogError = null
                onSubmitAction(
                    req.requestId,
                    "leave",
                    "",
                    "",
                    note,
                    null,
                    {
                        isSubmitting = false
                        leaveRequestTarget = null
                        snackbarMessage = "Approved as Annual Leave for ${req.engineerName}!"
                        isErrorMessage = false
                    },
                    { err ->
                        isSubmitting = false
                        dialogError = err
                        snackbarMessage = err
                        isErrorMessage = true
                    }
                )
            }
        )
    }

    // 3. Reject Dialog
    rejectRequestTarget?.let { req ->
        var isSubmitting by remember(req.requestId) { mutableStateOf(false) }
        var dialogError by remember(req.requestId) { mutableStateOf<String?>(null) }
        RejectApprovalDialog(
            request = req,
            isSubmitting = isSubmitting,
            errorMessage = dialogError,
            onDismiss = { if (!isSubmitting) rejectRequestTarget = null },
            onConfirm = { note ->
                isSubmitting = true
                dialogError = null
                onSubmitAction(
                    req.requestId,
                    "reject",
                    "",
                    "",
                    note,
                    null,
                    {
                        isSubmitting = false
                        rejectRequestTarget = null
                        snackbarMessage = "Request rejected."
                        isErrorMessage = false
                    },
                    { err ->
                        isSubmitting = false
                        dialogError = err
                        snackbarMessage = err
                        isErrorMessage = true
                    }
                )
            }
        )
    }

    // 4. Partial / Full Revoke Approval Dialog
    revokeRequestTarget?.let { req ->
        var selectedDates by remember(req.requestId) {
            mutableStateOf(if (req.dates.size == 1) req.dates.toSet() else emptySet())
        }
        var revokeNote by remember(req.requestId) { mutableStateOf("") }
        var isRevoking by remember(req.requestId) { mutableStateOf(false) }
        var revokeError by remember(req.requestId) { mutableStateOf<String?>(null) }
        val allSelected = req.dates.isNotEmpty() && selectedDates.size == req.dates.size
        val selectedCount = selectedDates.size

        AlertDialog(
            onDismissRequest = { if (!isRevoking) revokeRequestTarget = null },
            title = {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Default.Warning, contentDescription = null, tint = Color(0xFFEF4444))
                    Text("Revoke Approved Leave", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                }
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        text = "${req.engineerName.ifBlank { req.engineerId }} • ${req.requestId}",
                        fontSize = 12.sp,
                        color = NeumorphicTokens.TextMuted
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Select day(s) to revoke:", fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = NeumorphicTokens.TextMain)
                        if (req.dates.size > 1) {
                            TextButton(
                                enabled = !isRevoking,
                                onClick = {
                                    selectedDates = if (allSelected) emptySet() else req.dates.toSet()
                                },
                                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp)
                            ) {
                                Text(
                                    text = if (allSelected) "Clear All" else "Select All",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }

                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(max = 200.dp)
                            .verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        req.dates.forEach { dStr ->
                            val isChecked = selectedDates.contains(dStr)
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = if (isChecked) Color(0xFFEF4444).copy(alpha = 0.08f) else NeumorphicTokens.SurfaceContrast,
                                border = if (isChecked) BorderStroke(1.dp, Color(0xFFEF4444)) else null,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable(enabled = !isRevoking) {
                                        selectedDates = if (isChecked) selectedDates - dStr else selectedDates + dStr
                                    }
                            ) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 8.dp, vertical = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Checkbox(
                                        checked = isChecked,
                                        enabled = !isRevoking,
                                        onCheckedChange = { checked ->
                                            selectedDates = if (checked) selectedDates + dStr else selectedDates - dStr
                                        },
                                        colors = CheckboxDefaults.colors(checkedColor = Color(0xFFEF4444))
                                    )
                                    Text(
                                        text = formatDisplayDateCompact(dStr),
                                        fontSize = 13.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = NeumorphicTokens.TextMain
                                    )
                                }
                            }
                        }
                    }

                    OutlinedTextField(
                        value = revokeNote,
                        enabled = !isRevoking,
                        onValueChange = { revokeNote = it },
                        label = { Text("Reason / note (optional)", fontSize = 12.sp) },
                        singleLine = false,
                        maxLines = 2,
                        modifier = Modifier.fillMaxWidth()
                    )

                    if (!revokeError.isNullOrBlank()) {
                        Text(revokeError!!, fontSize = 12.sp, color = Color(0xFFDC2626), fontWeight = FontWeight.SemiBold)
                    }

                    Text(
                        text = "Only selected day(s) will be restored on the roster and refunded to quota. Unselected day(s) stay approved.",
                        fontSize = 11.5.sp,
                        color = NeumorphicTokens.TextMuted
                    )
                }
            },
            confirmButton = {
                val btnLabel = when {
                    selectedCount == 0 -> "Select Day(s)"
                    allSelected && req.dates.size > 1 -> "Revoke All ($selectedCount)"
                    else -> "Revoke $selectedCount Day${if (selectedCount == 1) "" else "s"}"
                }
                com.rosterx.presentation.components.LoadingButton(
                    isLoading = isRevoking,
                    enabled = selectedCount > 0,
                    text = btnLabel,
                    loadingText = "Revoking...",
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFEF4444)),
                    onClick = {
                        val target = req
                        val datesToRevoke = selectedDates.sorted()
                        val noteToSend = revokeNote.trim().ifBlank { "Revoked by manager" }
                        val isPartial = datesToRevoke.size < target.dates.size
                        isRevoking = true
                        revokeError = null
                        onSubmitAction(
                            target.requestId,
                            "revoke",
                            "",
                            "",
                            noteToSend,
                            datesToRevoke,
                            {
                                isRevoking = false
                                revokeRequestTarget = null
                                snackbarMessage = if (isPartial) {
                                    "Revoked ${datesToRevoke.size} day(s). Remaining day(s) stay approved."
                                } else {
                                    "Leave approval revoked. Shifts restored & engineer notified."
                                }
                                isErrorMessage = false
                            },
                            { err ->
                                isRevoking = false
                                revokeError = err
                                snackbarMessage = err
                                isErrorMessage = true
                            }
                        )
                    }
                )
            },
            dismissButton = {
                TextButton(
                    enabled = !isRevoking,
                    onClick = { if (!isRevoking) revokeRequestTarget = null }
                ) {
                    Text("Cancel", color = NeumorphicTokens.TextMuted)
                }
            }
        )
    }

    // 5. Leave Policy Settings Dialog
    if (showSettingsDialog) {
        var isSavingPolicy by remember { mutableStateOf(false) }
        var policyError by remember { mutableStateOf<String?>(null) }
        LeaveSettingsDialog(
            initialCapping = state.leaveCappingEnabled,
            initialQuota = state.leaveAnnualQuota,
            isSaving = isSavingPolicy,
            errorMessage = policyError,
            onDismiss = { if (!isSavingPolicy) showSettingsDialog = false },
            onSave = { cappingEnabled, annualQuota ->
                isSavingPolicy = true
                policyError = null
                onSaveSettings?.invoke(cappingEnabled, annualQuota, {
                    isSavingPolicy = false
                    showSettingsDialog = false
                    snackbarMessage = "Leave policy updated: ${if (cappingEnabled) "$annualQuota days/year" else "Uncapped (Unlimited)"}"
                    isErrorMessage = false
                }, { err ->
                    isSavingPolicy = false
                    policyError = err
                    snackbarMessage = err
                    isErrorMessage = true
                }) ?: run {
                    isSavingPolicy = false
                    showSettingsDialog = false
                }
            }
        )
    }
}

@Composable
private fun PendingQueueTab(
    state: PortalState,
    onOpenSwapDialog: (LeaveRequestDto) -> Unit,
    onOpenLeaveDialog: (LeaveRequestDto) -> Unit,
    onOpenRejectDialog: (LeaveRequestDto) -> Unit
) {
    if (state.isLoadingAdminLeave && state.adminPendingLeaveRequests.isEmpty()) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(top = 40.dp),
            contentAlignment = Alignment.Center
        ) {
            CircularProgressIndicator(
                color = NeumorphicTokens.Accent,
                modifier = Modifier.size(36.dp)
            )
        }
        return
    }

    if (state.adminPendingLeaveRequests.isEmpty()) {
        NeumorphicCard(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 24.dp),
            style = NeumorphicElevationStyle.RaisedSubtle,
            shape = RoundedCornerShape(20.dp)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Box(
                    modifier = Modifier
                        .size(56.dp)
                        .clip(CircleShape)
                        .background(Color(0xFF10B981).copy(alpha = 0.15f)),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Default.CheckCircle,
                        contentDescription = null,
                        tint = Color(0xFF10B981),
                        modifier = Modifier.size(32.dp)
                    )
                }

                Text(
                    text = "Queue is Clear",
                    fontSize = 17.sp,
                    fontWeight = FontWeight.Bold,
                    color = NeumorphicTokens.TextMain
                )

                Text(
                    text = "No pending leave or duty shift swap requests at this time. All team schedules are up to date.",
                    fontSize = 12.sp,
                    color = NeumorphicTokens.TextMuted,
                    textAlign = TextAlign.Center,
                    lineHeight = 17.sp
                )
            }
        }
        return
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(14.dp),
        contentPadding = PaddingValues(bottom = 32.dp)
    ) {
        items(state.adminPendingLeaveRequests, key = { it.requestId }) { req ->
            PendingRequestCard(
                request = req,
                onSwap = { onOpenSwapDialog(req) },
                onLeave = { onOpenLeaveDialog(req) },
                onReject = { onOpenRejectDialog(req) }
            )
        }
    }
}

@Composable
private fun PendingRequestCard(
    request: LeaveRequestDto,
    onSwap: () -> Unit,
    onLeave: () -> Unit,
    onReject: () -> Unit
) {
    NeumorphicCard(
        modifier = Modifier.fillMaxWidth(),
        style = NeumorphicElevationStyle.RaisedSubtle,
        shape = RoundedCornerShape(18.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            // Header: Engineer name, timestamp, badge
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .background(NeumorphicTokens.Accent.copy(alpha = 0.15f)),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        text = request.engineerName.take(1).uppercase().ifBlank { "E" },
                        fontWeight = FontWeight.Bold,
                        color = NeumorphicTokens.Accent,
                        fontSize = 15.sp
                    )
                }

                Spacer(modifier = Modifier.width(10.dp))

                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = request.engineerName.ifBlank { request.engineerId },
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = NeumorphicTokens.TextMain
                    )
                    Text(
                        text = "Submitted ${formatTimestampCompact(request.createdAt)}",
                        fontSize = 11.sp,
                        color = NeumorphicTokens.TextMuted
                    )
                }

                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = Color(0xFFF59E0B).copy(alpha = 0.15f)
                ) {
                    Text(
                        text = "PENDING",
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFFD97706),
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                    )
                }
            }

            // Dates & Duration
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(NeumorphicTokens.Canvas)
                    .padding(horizontal = 10.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    imageVector = Icons.Default.DateRange,
                    contentDescription = null,
                    tint = NeumorphicTokens.Accent,
                    modifier = Modifier.size(16.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "${request.dates.size} Day(s): ${formatDatesListCompact(request.dates)}",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = NeumorphicTokens.TextMain
                )
            }

            // Reason
            if (request.reason.isNotBlank()) {
                Text(
                    text = "\"${request.reason}\"",
                    fontSize = 12.sp,
                    color = NeumorphicTokens.TextMuted,
                    lineHeight = 16.sp,
                    modifier = Modifier.padding(horizontal = 2.dp)
                )
            }

            // Preferred Swap Partner badge
            if (request.preferredPartner.isNotBlank()) {
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = Color(0xFF3B82F6).copy(alpha = 0.12f)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(
                            imageVector = Icons.Default.SwapHoriz,
                            contentDescription = null,
                            tint = Color(0xFF2563EB),
                            modifier = Modifier.size(14.dp)
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(
                            text = "Requested Swap with: ${request.preferredPartner}",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            color = Color(0xFF2563EB)
                        )
                    }
                }
            }

            // Action Buttons
            HorizontalDivider(
                color = NeumorphicTokens.TextMuted.copy(alpha = 0.15f),
                thickness = 0.8.dp,
                modifier = Modifier.padding(vertical = 2.dp)
            )

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                // 1. Approve as Leave
                Button(
                    onClick = onLeave,
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF10B981)),
                    shape = RoundedCornerShape(12.dp),
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(
                        imageVector = Icons.Default.CheckCircle,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "Approve Leave",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color.White
                    )
                }

                // 2. Reject
                OutlinedButton(
                    onClick = onReject,
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = Color(0xFFEF4444)),
                    border = ButtonDefaults.outlinedButtonBorder.copy(brush = androidx.compose.ui.graphics.SolidColor(Color(0xFFEF4444).copy(alpha = 0.5f))),
                    shape = RoundedCornerShape(12.dp),
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    Text(
                        text = "Reject",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color(0xFFDC2626)
                    )
                }
            }
        }
    }
}

@Composable
private fun AuditHistoryTab(
    state: PortalState,
    onRevokeLeave: (LeaveRequestDto) -> Unit = {}
) {
    if (state.adminHistoricalLeaveRequests.isEmpty()) {
        NeumorphicCard(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 24.dp),
            style = NeumorphicElevationStyle.RaisedSubtle,
            shape = RoundedCornerShape(20.dp)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Icon(
                    imageVector = Icons.Default.History,
                    contentDescription = null,
                    tint = NeumorphicTokens.TextMuted,
                    modifier = Modifier.size(36.dp)
                )
                Text(
                    text = "No Historical Requests",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold,
                    color = NeumorphicTokens.TextMain
                )
                Text(
                    text = "Processed leave and swap decisions will appear in this audit log.",
                    fontSize = 12.sp,
                    color = NeumorphicTokens.TextMuted,
                    textAlign = TextAlign.Center
                )
            }
        }
        return
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        contentPadding = PaddingValues(bottom = 32.dp)
    ) {
        items(state.adminHistoricalLeaveRequests, key = { it.requestId }) { req ->
            val isSwap = req.status.contains("swap", ignoreCase = true)
            val isLeave = req.status.contains("leave", ignoreCase = true)
            val isRejected = req.status.contains("reject", ignoreCase = true)
            val isRevoked = req.status.contains("revoke", ignoreCase = true)
            val isApproved = (isSwap || isLeave || req.status.startsWith("approved", ignoreCase = true)) && !isRevoked

            NeumorphicCard(
                modifier = Modifier.fillMaxWidth(),
                style = NeumorphicElevationStyle.RaisedSubtle,
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = req.engineerName.ifBlank { req.engineerId },
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Bold,
                            color = NeumorphicTokens.TextMain,
                            modifier = Modifier.weight(1f)
                        )

                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = when {
                                isRevoked -> Color(0xFFEF4444).copy(alpha = 0.15f)
                                isSwap -> Color(0xFF2563EB).copy(alpha = 0.15f)
                                isLeave -> Color(0xFF10B981).copy(alpha = 0.15f)
                                isRejected -> Color(0xFFEF4444).copy(alpha = 0.15f)
                                else -> NeumorphicTokens.TextMuted.copy(alpha = 0.15f)
                            }
                        ) {
                            Text(
                                text = req.status.uppercase(),
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                color = when {
                                    isRevoked -> Color(0xFFDC2626)
                                    isSwap -> Color(0xFF2563EB)
                                    isLeave -> Color(0xFF059669)
                                    isRejected -> Color(0xFFDC2626)
                                    else -> NeumorphicTokens.TextMuted
                                },
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                            )
                        }
                    }

                    Text(
                        text = "${req.dates.size} Day(s): ${formatDatesListCompact(req.dates)}",
                        fontSize = 12.sp,
                        color = NeumorphicTokens.TextMuted
                    )

                    if (req.revokedDates.isNotEmpty() && !isRevoked) {
                        Text(
                            text = "Revoked: ${formatDatesListCompact(req.revokedDates)}",
                            fontSize = 11.sp,
                            color = NeumorphicTokens.TextMuted.copy(alpha = 0.8f),
                            textDecoration = androidx.compose.ui.text.style.TextDecoration.LineThrough
                        )
                    }

                    req.approval?.let { app ->
                        val swapPartner = app.swapPartner.orEmpty()
                        val swapShiftCode = app.swapShiftCode.orEmpty()
                        val adminNote = app.adminNote.orEmpty()
                        val approvedBy = app.approvedBy.orEmpty()
                        val approvedByName = app.approvedByName.orEmpty().ifBlank { approvedBy }
                        val approvedAt = app.approvedAt.orEmpty()

                        if (swapPartner.isNotBlank()) {
                            Text(
                                text = "Swapped with: $swapPartner ($swapShiftCode)",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = Color(0xFF2563EB)
                            )
                        }
                        if (adminNote.isNotBlank()) {
                            Text(
                                text = "Admin Note: $adminNote",
                                fontSize = 11.sp,
                                color = NeumorphicTokens.TextMuted
                            )
                        }
                        Text(
                            text = "Actioned by $approvedByName at ${formatTimestampCompact(approvedAt)}",
                            fontSize = 10.sp,
                            color = NeumorphicTokens.TextMuted
                        )
                        if (!app.revokedAt.isNullOrBlank()) {
                            val revBy = app.revokedName?.takeIf { it.isNotBlank() }
                                ?: app.revokedBy?.takeIf { it.isNotBlank() }
                                ?: "manager"
                            Text(
                                text = "Revoked by $revBy at ${formatTimestampCompact(app.revokedAt.orEmpty())}",
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = Color(0xFFDC2626)
                            )
                        }
                    }

                    if (isApproved) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.End
                        ) {
                            OutlinedButton(
                                onClick = { onRevokeLeave(req) },
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = Color(0xFFEF4444)),
                                border = androidx.compose.foundation.BorderStroke(1.dp, Color(0xFFEF4444).copy(alpha = 0.5f)),
                                shape = RoundedCornerShape(10.dp),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                                modifier = Modifier.height(32.dp)
                            ) {
                                Icon(Icons.Default.Cancel, contentDescription = null, tint = Color(0xFFEF4444), modifier = Modifier.size(14.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text("Revoke Leave", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = Color(0xFFEF4444))
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SwapApprovalDialog(
    request: LeaveRequestDto,
    eligiblePartners: List<EligibleSwapPartner>,
    isLoadingPartners: Boolean,
    isSubmitting: Boolean = false,
    errorMessage: String? = null,
    onDismiss: () -> Unit,
    onFetchPartners: (String) -> Unit,
    onConfirm: (partner: String, swapCode: String, note: String) -> Unit
) {
    var selectedPartner by remember { mutableStateOf(request.preferredPartner) }
    var swapCode by remember { mutableStateOf("") }
    var adminNote by remember { mutableStateOf("") }
    var partnerDropdownExpanded by remember { mutableStateOf(false) }

    // Fetch eligible partners on dialog mount
    LaunchedEffect(Unit) {
        val date = request.dates.firstOrNull().orEmpty()
        if (date.isNotBlank()) {
            onFetchPartners(date)
        }
    }

    // Auto-derive canonical swap code (matching web/server rule, no hyphens) when partner changes
    var userEditedSwapCode by remember { mutableStateOf(false) }
    LaunchedEffect(selectedPartner, eligiblePartners) {
        if (selectedPartner.isNotBlank() && !userEditedSwapCode) {
            val partnerObj = eligiblePartners.firstOrNull {
                it.username.equals(selectedPartner, ignoreCase = true) ||
                    it.name.equals(selectedPartner, ignoreCase = true)
            }
            val displayName = (partnerObj?.name?.ifBlank { partnerObj.username } ?: selectedPartner)
                .trim().uppercase()
            val parts = displayName.split(Regex("[\\s\\W]+")).filter { it.isNotBlank() }
            if (parts.isNotEmpty()) {
                val firstChar = parts[0].take(1)
                val sameInitial = eligiblePartners.filter { p ->
                    val pParts = p.name.ifBlank { p.username }.trim().uppercase()
                        .split(Regex("[\\s\\W]+")).filter { it.isNotBlank() }
                    pParts.isNotEmpty() && pParts[0].startsWith(firstChar)
                }
                swapCode = when {
                    sameInitial.size <= 1 -> "SW$firstChar"
                    else -> {
                        val two = parts[0].take(2)
                        val twoCollisions = sameInitial.filter { p ->
                            val pParts = p.name.ifBlank { p.username }.trim().uppercase()
                                .split(Regex("[\\s\\W]+")).filter { it.isNotBlank() }
                            pParts.isNotEmpty() && pParts[0].take(2) == two
                        }
                        if (twoCollisions.size > 1 && parts.size >= 2) {
                            "SW${parts[0].first()}${parts[1].first()}"
                        } else {
                            "SW$two"
                        }
                    }
                }
            }
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text(
                text = "Approve Shift Swap",
                fontSize = 17.sp,
                fontWeight = FontWeight.Bold,
                color = NeumorphicTokens.TextMain
            )
        },
        text = {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Text(
                    text = "Assign an off-duty partner to cover ${request.engineerName}'s shift on ${formatDatesListCompact(request.dates)}.",
                    fontSize = 12.sp,
                    color = NeumorphicTokens.TextMuted,
                    lineHeight = 16.sp
                )

                // Partner Selection Dropdown
                Text(
                    text = "Covering Partner:",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = NeumorphicTokens.TextMain
                )

                ExposedDropdownMenuBox(
                    expanded = partnerDropdownExpanded,
                    onExpandedChange = { partnerDropdownExpanded = it }
                ) {
                    OutlinedTextField(
                        value = selectedPartner,
                        onValueChange = { selectedPartner = it },
                        readOnly = false,
                        placeholder = { Text("Select or type covering colleague", fontSize = 12.sp) },
                        trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = partnerDropdownExpanded) },
                        modifier = Modifier
                            .menuAnchor()
                            .fillMaxWidth(),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = NeumorphicTokens.Accent,
                            unfocusedBorderColor = NeumorphicTokens.TextMuted.copy(alpha = 0.3f)
                        ),
                        shape = RoundedCornerShape(12.dp),
                        singleLine = true
                    )

                    ExposedDropdownMenu(
                        expanded = partnerDropdownExpanded,
                        onDismissRequest = { partnerDropdownExpanded = false }
                    ) {
                        if (isLoadingPartners) {
                            DropdownMenuItem(
                                text = { Text("Loading available colleagues...", fontSize = 12.sp) },
                                onClick = { }
                            )
                        } else if (eligiblePartners.isEmpty()) {
                            DropdownMenuItem(
                                text = { Text("No off-duty partners found for this date", fontSize = 12.sp) },
                                onClick = { partnerDropdownExpanded = false }
                            )
                        } else {
                            eligiblePartners.forEach { p ->
                                DropdownMenuItem(
                                    text = {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(
                                                text = p.name.ifBlank { p.username },
                                                fontSize = 13.sp,
                                                fontWeight = FontWeight.Medium
                                            )
                                            Surface(
                                                shape = RoundedCornerShape(6.dp),
                                                color = if (p.isOff) Color(0xFF10B981).copy(alpha = 0.15f) else Color(0xFF3B82F6).copy(alpha = 0.15f)
                                            ) {
                                                Text(
                                                    text = if (p.isOff) "OFF" else p.shift,
                                                    fontSize = 10.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = if (p.isOff) Color(0xFF059669) else Color(0xFF2563EB),
                                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                                )
                                            }
                                        }
                                    },
                                    onClick = {
                                        selectedPartner = p.username
                                        partnerDropdownExpanded = false
                                    }
                                )
                            }
                        }
                    }
                }

                // Swap Shift Code Input
                OutlinedTextField(
                    value = swapCode,
                    onValueChange = {
                        userEditedSwapCode = true
                        swapCode = it.uppercase().replace("-", "").replace(" ", "")
                    },
                    label = { Text("Roster Shift Code (e.g. SWA)", fontSize = 12.sp) },
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = NeumorphicTokens.Accent,
                        unfocusedBorderColor = NeumorphicTokens.TextMuted.copy(alpha = 0.3f)
                    ),
                    shape = RoundedCornerShape(12.dp),
                    singleLine = true
                )

                // Optional Admin Note
                OutlinedTextField(
                    value = adminNote,
                    onValueChange = { adminNote = it },
                    label = { Text("Manager Note (optional)", fontSize = 12.sp) },
                    modifier = Modifier.fillMaxWidth(),
                    enabled = !isSubmitting,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = NeumorphicTokens.Accent,
                        unfocusedBorderColor = NeumorphicTokens.TextMuted.copy(alpha = 0.3f)
                    ),
                    shape = RoundedCornerShape(12.dp),
                    maxLines = 2
                )
                if (!errorMessage.isNullOrBlank()) {
                    Text(errorMessage, fontSize = 12.sp, color = Color(0xFFDC2626), fontWeight = FontWeight.SemiBold)
                }
            }
        },
        confirmButton = {
            com.rosterx.presentation.components.LoadingButton(
                isLoading = isSubmitting,
                enabled = selectedPartner.isNotBlank(),
                text = "Confirm Swap",
                loadingText = "Approving...",
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF2563EB)),
                shape = RoundedCornerShape(12.dp),
                onClick = { onConfirm(selectedPartner, swapCode.trim().uppercase(), adminNote) }
            )
        },
        dismissButton = {
            TextButton(enabled = !isSubmitting, onClick = onDismiss) {
                Text("Cancel", color = NeumorphicTokens.TextMuted)
            }
        },
        containerColor = NeumorphicTokens.Surface,
        shape = RoundedCornerShape(20.dp)
    )
}

@Composable
private fun LeaveApprovalConfirmDialog(
    request: LeaveRequestDto,
    isSubmitting: Boolean = false,
    errorMessage: String? = null,
    onDismiss: () -> Unit,
    onConfirm: (note: String) -> Unit
) {
    var adminNote by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = { if (!isSubmitting) onDismiss() },
        title = {
            Text(
                text = "Approve as Annual Leave",
                fontSize = 17.sp,
                fontWeight = FontWeight.Bold,
                color = NeumorphicTokens.TextMain
            )
        },
        text = {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text(
                    text = "Approve ${request.dates.size} day(s) (${formatDatesListCompact(request.dates)}) for ${request.engineerName} as Paid Annual Leave?\n\nThis will assign 'L' to their roster shifts and deduct ${request.dates.size} day(s) from their annual quota balance.",
                    fontSize = 12.sp,
                    color = NeumorphicTokens.TextMuted,
                    lineHeight = 17.sp
                )

                OutlinedTextField(
                    value = adminNote,
                    enabled = !isSubmitting,
                    onValueChange = { adminNote = it },
                    label = { Text("Manager Note (optional)", fontSize = 12.sp) },
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = NeumorphicTokens.Accent,
                        unfocusedBorderColor = NeumorphicTokens.TextMuted.copy(alpha = 0.3f)
                    ),
                    shape = RoundedCornerShape(12.dp),
                    maxLines = 2
                )
                if (!errorMessage.isNullOrBlank()) {
                    Text(errorMessage, fontSize = 12.sp, color = Color(0xFFDC2626), fontWeight = FontWeight.SemiBold)
                }
            }
        },
        confirmButton = {
            com.rosterx.presentation.components.LoadingButton(
                isLoading = isSubmitting,
                text = "Confirm Leave",
                loadingText = "Approving...",
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF10B981)),
                shape = RoundedCornerShape(12.dp),
                onClick = { onConfirm(adminNote) }
            )
        },
        dismissButton = {
            TextButton(enabled = !isSubmitting, onClick = onDismiss) {
                Text("Cancel", color = NeumorphicTokens.TextMuted)
            }
        },
        containerColor = NeumorphicTokens.Surface,
        shape = RoundedCornerShape(20.dp)
    )
}

@Composable
private fun RejectApprovalDialog(
    request: LeaveRequestDto,
    isSubmitting: Boolean = false,
    errorMessage: String? = null,
    onDismiss: () -> Unit,
    onConfirm: (note: String) -> Unit
) {
    var rejectReason by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = { if (!isSubmitting) onDismiss() },
        title = {
            Text(
                text = "Reject Request",
                fontSize = 17.sp,
                fontWeight = FontWeight.Bold,
                color = Color(0xFFEF4444)
            )
        },
        text = {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text(
                    text = "Are you sure you want to reject the leave/swap request from ${request.engineerName} for ${formatDatesListCompact(request.dates)}?",
                    fontSize = 12.sp,
                    color = NeumorphicTokens.TextMuted,
                    lineHeight = 16.sp
                )

                OutlinedTextField(
                    value = rejectReason,
                    enabled = !isSubmitting,
                    onValueChange = { rejectReason = it },
                    label = { Text("Reason for Rejection", fontSize = 12.sp) },
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = Color(0xFFEF4444),
                        unfocusedBorderColor = NeumorphicTokens.TextMuted.copy(alpha = 0.3f)
                    ),
                    shape = RoundedCornerShape(12.dp),
                    maxLines = 2
                )
                if (!errorMessage.isNullOrBlank()) {
                    Text(errorMessage, fontSize = 12.sp, color = Color(0xFFDC2626), fontWeight = FontWeight.SemiBold)
                }
            }
        },
        confirmButton = {
            com.rosterx.presentation.components.LoadingButton(
                isLoading = isSubmitting,
                text = "Reject Request",
                loadingText = "Rejecting...",
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFEF4444)),
                shape = RoundedCornerShape(12.dp),
                onClick = { onConfirm(rejectReason) }
            )
        },
        dismissButton = {
            TextButton(enabled = !isSubmitting, onClick = onDismiss) {
                Text("Cancel", color = NeumorphicTokens.TextMuted)
            }
        },
        containerColor = NeumorphicTokens.Surface,
        shape = RoundedCornerShape(20.dp)
    )
}

@Composable
fun LeaveSettingsDialog(
    initialCapping: Boolean,
    initialQuota: Int,
    isSaving: Boolean = false,
    errorMessage: String? = null,
    onDismiss: () -> Unit,
    onSave: (cappingEnabled: Boolean, annualQuota: Int) -> Unit
) {
    var cappingEnabled by remember { mutableStateOf(initialCapping) }
    var quota by remember { mutableIntStateOf(if (initialQuota > 0) initialQuota else 14) }
    var showConfirmSave by remember { mutableStateOf(false) }

    if (showConfirmSave) {
        AlertDialog(
            onDismissRequest = { if (!isSaving) showConfirmSave = false },
            title = {
                Text("Confirm Policy Changes", fontWeight = FontWeight.Bold, fontSize = 16.sp)
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        if (cappingEnabled)
                            "Enable annual quota capping at $quota days per calendar year for all engineers?"
                        else
                            "Disable annual leave capping completely? Engineers will be able to apply for unlimited leave days without quota restrictions.",
                        fontSize = 13.sp,
                        color = NeumorphicTokens.TextMain
                    )
                    if (!errorMessage.isNullOrBlank()) {
                        Text(errorMessage, fontSize = 12.sp, color = Color(0xFFDC2626), fontWeight = FontWeight.SemiBold)
                    }
                }
            },
            confirmButton = {
                com.rosterx.presentation.components.LoadingButton(
                    isLoading = isSaving,
                    text = "Yes, Save",
                    loadingText = "Saving...",
                    colors = ButtonDefaults.buttonColors(containerColor = NeumorphicTokens.AccentSalmon),
                    onClick = { onSave(cappingEnabled, quota) }
                )
            },
            dismissButton = {
                TextButton(enabled = !isSaving, onClick = { if (!isSaving) showConfirmSave = false }) {
                    Text("Cancel", color = NeumorphicTokens.TextMuted)
                }
            }
        )
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Icons.Default.Settings, contentDescription = null, tint = NeumorphicTokens.Accent)
                Text("Annual Leave Settings", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            }
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                // Toggle Capping
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                        Text(
                            text = "Annual Quota Capping",
                            fontWeight = FontWeight.Bold,
                            fontSize = 13.5.sp,
                            color = NeumorphicTokens.TextMain
                        )
                        Text(
                            text = if (cappingEnabled) "Capped at $quota days/year" else "Disabled (Unlimited / Uncapped)",
                            fontSize = 11.sp,
                            color = if (cappingEnabled) NeumorphicTokens.Accent else Color(0xFF10B981)
                        )
                    }
                    Switch(
                        checked = cappingEnabled,
                        onCheckedChange = { cappingEnabled = it },
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = Color.White,
                            checkedTrackColor = NeumorphicTokens.AccentSalmon
                        )
                    )
                }

                if (cappingEnabled) {
                    HorizontalDivider(color = NeumorphicTokens.Canvas)
                    // Quota Days Stepper
                    Text(
                        text = "Yearly Allowance (Days)",
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp,
                        color = NeumorphicTokens.TextMain
                    )
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        OutlinedButton(
                            onClick = { if (quota > 1) quota-- },
                            enabled = quota > 1,
                            shape = CircleShape,
                            modifier = Modifier.size(38.dp),
                            contentPadding = PaddingValues(0.dp)
                        ) {
                            Text("-", fontSize = 18.sp, fontWeight = FontWeight.Bold)
                        }

                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = NeumorphicTokens.InputSurface,
                            modifier = Modifier.padding(horizontal = 16.dp)
                        ) {
                            Text(
                                text = "$quota Days",
                                fontWeight = FontWeight.ExtraBold,
                                fontSize = 16.sp,
                                color = NeumorphicTokens.TextMain,
                                modifier = Modifier.padding(horizontal = 18.dp, vertical = 8.dp)
                            )
                        }

                        OutlinedButton(
                            onClick = { if (quota < 90) quota++ },
                            enabled = quota < 90,
                            shape = CircleShape,
                            modifier = Modifier.size(38.dp),
                            contentPadding = PaddingValues(0.dp)
                        ) {
                            Text("+", fontSize = 18.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                } else {
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = Color(0xFF10B981).copy(alpha = 0.12f),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = "ℹ️ When capping is disabled, quota limits are removed. All engineers can apply for leave freely without annual balance restrictions.",
                            fontSize = 11.5.sp,
                            color = Color(0xFF065F46),
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { showConfirmSave = true },
                colors = ButtonDefaults.buttonColors(containerColor = NeumorphicTokens.AccentSalmon)
            ) {
                Text("Save Changes", color = Color.White, fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancel", color = NeumorphicTokens.TextMuted)
            }
        },
        containerColor = NeumorphicTokens.Surface,
        shape = RoundedCornerShape(20.dp)
    )
}