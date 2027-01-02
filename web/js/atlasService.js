/**
 * RosterX - MongoDB Atlas Native Bridge & Sync Service
 * 
 * Supports:
 * 1. Native Python PyMongo REST API bridge with JWT Bearer authentication
 * 2. LocalStorage offline cache with full BSON/JSON parity
 * 3. Real-time Telemetry (Users & System Runtime)
 * 4. Automatic month switching sync and live publishing
 */

import { ENGINEERS } from './constants.js?v=2.12.2';

const STORAGE_KEYS = {
  CONFIG: 'rosterx_atlas_config',
  ENGINEERS: 'rosterx_engineers_list',
  ENGINEERS_LEGACY: 'rosterx_engineers_cache',
  ROSTERS: 'rosterx_rosters_cache',
  ACTIVE_ROSTER_ID: 'rosterx_active_roster_id',
  AUTH_TOKEN: 'rosterx_auth_token'
};

export class AtlasService {
  constructor() {
    this.config = this.loadConfig();
    this.status = 'offline'; // 'synced' | 'unsaved' | 'offline' | 'draft'
    this.listeners = [];
  }

  getAuthHeaders(extra = {}) {
    let token = null;
    try {
      token = (typeof localStorage !== 'undefined' && (localStorage.getItem(STORAGE_KEYS.AUTH_TOKEN) || localStorage.getItem('rosterx_token'))) ||
              (typeof sessionStorage !== 'undefined' && (sessionStorage.getItem(STORAGE_KEYS.AUTH_TOKEN) || sessionStorage.getItem('rosterx_token')));
    } catch (_) {}
    const headers = { 'Accept': 'application/json', ...extra };
    if (typeof window !== 'undefined' && typeof navigator !== 'undefined') {
      const isStandalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
        || Boolean(navigator.standalone);
      const ua = String(navigator.userAgent || '');
      const isIos = /iPhone|iPad|iPod/i.test(ua);
      headers['X-Client-Platform'] = isStandalone ? 'PWA' : (isIos ? 'iOS' : 'Web');
      headers['X-App-Version'] = '2.22.0';
    }
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  getApiBase() {
    if (typeof window !== 'undefined' && window.location && window.location.protocol.startsWith('http')) {
      // In browser, ALWAYS prioritize current origin to avoid mixed-content or stale tunnel blocks
      const currentOriginApi = `${window.location.origin}/api`.replace(/\/+$/, '');
      let url = (this.config.endpointUrl || '').trim().replace(/\/+$/, '');

      const isDifferentOrigin = url && !url.startsWith(window.location.origin);
      if (!url || isDifferentOrigin || url.includes('data.mongodb-api.com')) {
        url = currentOriginApi;
        this.config.endpointUrl = url;
        this.saveConfig(this.config);
      }
      return url;
    }
    return (this.config.endpointUrl || 'http://localhost:8000/api').replace(/\/+$/, '');
  }

  loadConfig() {
    const origin = (typeof window !== 'undefined' && window.location && window.location.origin)
      ? window.location.origin
      : 'http://localhost:8000';

    const defaultCfg = {
      appId: '',
      endpointUrl: `${origin}/api`,
      apiKey: '',
      clusterName: 'Cluster0',
      database: 'rosterx',
      mongoUri: '',
      isLiveConnected: true
    };

    try {
      const stored = localStorage.getItem(STORAGE_KEYS.CONFIG);
      if (stored) {
        const parsed = JSON.parse(stored);
        const url = parsed.endpointUrl || '';
        const isDifferentOrigin = url && typeof window !== 'undefined' && window.location && !url.startsWith(window.location.origin);
        if (!url || url.includes('data.mongodb-api.com') || isDifferentOrigin) {
          parsed.endpointUrl = `${origin}/api`;
        }
        return { ...defaultCfg, ...parsed, isLiveConnected: true };
      }
      return defaultCfg;
    } catch {
      return defaultCfg;
    }
  }

  saveConfig(newConfig) {
    this.config = { ...this.config, ...newConfig };
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(this.config));
    }
    this.notifyStatusChange();
  }

  onStatusChange(callback) {
    this.listeners.push(callback);
  }

  notifyStatusChange(status = this.status) {
    this.status = status;
    this.listeners.forEach(cb => {
      try { cb(this.status, this.config); } catch (e) { console.warn('Status callback error:', e); }
    });
  }

  async fetchWithTimeout(resource, options = {}, timeoutMs = 9000) {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(resource, {
        ...options,
        signal: controller.signal
      });
      clearTimeout(id);
      return response;
    } catch (err) {
      clearTimeout(id);
      throw err;
    }
  }

  /**
   * Test connection to Atlas via native Python bridge (/api/test-connection)
   */
  async testConnection() {
    const base = this.getApiBase();
    try {
      const response = await this.fetchWithTimeout(`${base}/test-connection`, {
        method: 'GET',
        headers: this.getAuthHeaders()
      }, 7000);
      const data = await response.json();
      if (response.ok && data.success) {
        this.config.isLiveConnected = true;
        this.saveConfig(this.config);
        this.notifyStatusChange('synced');
        return {
          success: true,
          message: `Atlas ${data.cluster || this.config.clusterName || 'Cluster0'} Connected & Verified!`
        };
      } else {
        return {
          success: false,
          message: data.message || `Atlas status check failed (HTTP ${response.status})`
        };
      }
    } catch (err) {
      return {
        success: false,
        message: `Could not reach backend bridge at ${base}: ${err.message}`
      };
    }
  }

  /**
   * Retrieve live operational user metrics (/api/telemetry/users)
   */
  async getUserTelemetry() {
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/telemetry/users`, {
        method: 'GET',
        headers: this.getAuthHeaders()
      }, 7000);
      if (res.ok) {
        const json = await res.json();
        return json.data || null;
      }
    } catch (err) {
      console.warn('Failed to fetch user telemetry:', err);
    }
    return null;
  }

  /**
   * Retrieve full device & latest 50 audit history for one user (/api/telemetry/users/{username}/history)
   */
  async getUserHistory(username) {
    const uname = String(username || '').trim();
    if (!uname) return null;
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/telemetry/users/${encodeURIComponent(uname)}/history`, {
        method: 'GET',
        headers: this.getAuthHeaders()
      }, 8000);
      if (res.ok) {
        const json = await res.json();
        return json.data || null;
      }
    } catch (err) {
      console.warn('Failed to fetch user history:', err);
    }
    return null;
  }

  /**
   * Retrieve live host runtime & MongoDB Atlas diagnostics (/api/telemetry/server)
   */
  async getServerTelemetry() {
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/telemetry/server`, {
        method: 'GET',
        headers: this.getAuthHeaders()
      }, 7000);
      if (res.ok) {
        const json = await res.json();
        return json.data || null;
      }
    } catch (err) {
      console.warn('Failed to fetch server telemetry:', err);
    }
    return null;
  }

  /**
   * Retrieve list of all engineers (from Atlas /api/engineers or offline cache)
   */
  async getEngineers() {
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/engineers`, {
        method: 'GET',
        headers: this.getAuthHeaders()
      }, 8000);
      if (res.status === 401) {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem('rosterx_auth_user');
          localStorage.removeItem('rosterx_auth_token');
        }
        window.location.replace('login.html?session_expired=1');
        return ENGINEERS;
      }
      if (res.ok) {
        const data = await res.json();
        if (data.documents && Array.isArray(data.documents)) {
          const mockUn = new Set(["alexr", "sarahc", "davids", "elenar", "samirp", "hannahk", "marcusv", "danielc", "rachelr", "robertk"]);
          const validDocs = data.documents.filter(d => !mockUn.has(String(d.username || '').toLowerCase()));
          localStorage.setItem(STORAGE_KEYS.ENGINEERS, JSON.stringify(validDocs));
          localStorage.setItem(STORAGE_KEYS.ENGINEERS_LEGACY, JSON.stringify(validDocs));
          return validDocs;
        }
      }
    } catch (err) {
      console.warn('Atlas live fetch engineers failed, using cached list:', err);
    }

    try {
      const cached = localStorage.getItem(STORAGE_KEYS.ENGINEERS) || localStorage.getItem(STORAGE_KEYS.ENGINEERS_LEGACY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const mockUn = new Set(["alexr", "sarahc", "davids", "elenar", "samirp", "hannahk", "marcusv", "danielc", "rachelr", "robertk"]);
          return parsed.filter(d => !mockUn.has(String(d.username || '').toLowerCase()));
        }
      }
    } catch (e) {
      console.warn('Error reading local engineers cache:', e);
    }

    const defaultSeed = JSON.parse(JSON.stringify(ENGINEERS));
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.ENGINEERS, JSON.stringify(defaultSeed));
      localStorage.setItem(STORAGE_KEYS.ENGINEERS_LEGACY, JSON.stringify(defaultSeed));
    }
    return defaultSeed;
  }

  /**
   * Sync engineers list to Atlas (/api/engineers)
   */
  async saveEngineers(engineersList) {
    if (!Array.isArray(engineersList) || engineersList.length === 0) return { success: false, message: 'No engineers to save' };
    
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.ENGINEERS, JSON.stringify(engineersList));
      localStorage.setItem(STORAGE_KEYS.ENGINEERS_LEGACY, JSON.stringify(engineersList));
    }

    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/engineers`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ engineers: engineersList })
      }, 9000);
      const data = await res.json();
      return data;
    } catch (err) {
      console.warn('Failed to sync engineers to Atlas:', err);
      return { success: false, message: err.message };
    }
  }

  /**
   * Fetch roster by ID (e.g., '2026-10' or '2026-11') from /api/roster/<id>
   */
  async getRoster(rosterId, { respectNotFound = false } = {}) {
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/roster/${rosterId}`, {
        method: 'GET',
        headers: this.getAuthHeaders()
      }, 8000);
      if (res.status === 401) {
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem('rosterx_auth_user');
          localStorage.removeItem('rosterx_auth_token');
        }
        window.location.replace('login.html?session_expired=1');
        return null;
      }
      // Engineer requests receive 404 for both unpublished and absent rosters.
      if (respectNotFound && res.status === 404) return null;
      if (res.ok) {
        const data = await res.json();
        const doc = data.document || data.data || data;
        if (doc && (doc.engineers || doc._id)) {
          this.config.isLiveConnected = true;
          this.saveLocalRoster(doc);
          this.notifyStatusChange('synced');
          return doc;
        }
      }
    } catch (err) {
      console.warn(`Atlas live fetch roster failed on base ${base}:`, err);
    }

    // LocalStorage fallback cache
    try {
      const rostersMap = JSON.parse(localStorage.getItem(STORAGE_KEYS.ROSTERS) || '{}');
      const cached = rostersMap[rosterId];
      if (cached && Array.isArray(cached.engineers) && cached.engineers.length >= 5) {
        return cached;
      }
    } catch (e) {
      console.warn('Error reading local rosters cache:', e);
    }
    return null;
  }

  /**
   * Save roster document to Atlas (/api/roster) & LocalStorage
   */
  async saveRoster(rosterDoc) {
    this.saveLocalRoster(rosterDoc);
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/roster`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(rosterDoc)
      }, 10000);
      const data = await res.json();
      if (res.ok && data.success) {
        this.notifyStatusChange('synced');
        return { success: true, message: data.message || 'Synced to Database' };
      } else {
        this.notifyStatusChange('unsaved');
        return { success: false, message: data.message || `Atlas returned HTTP ${res.status}` };
      }
    } catch (err) {
      this.notifyStatusChange('unsaved');
      return { success: false, message: `Saved locally, network error during Atlas sync: ${err.message}` };
    }
  }

  saveLocalRoster(rosterDoc) {
    if (typeof localStorage === 'undefined' || !rosterDoc || !rosterDoc._id) return;
    try {
      const rostersMap = JSON.parse(localStorage.getItem(STORAGE_KEYS.ROSTERS) || '{}');
      rostersMap[rosterDoc._id] = rosterDoc;
      localStorage.setItem(STORAGE_KEYS.ROSTERS, JSON.stringify(rostersMap));
    } catch (e) {
      console.warn('Error saving local roster:', e);
    }
  }

  /**
   * Retrieve active operational constraints from backend (/api/constraints)
   */
  async getConstraints() {
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/constraints`, {
        headers: this.getAuthHeaders()
      }, 5000);
      if (res.ok) {
        const data = await res.json();
        return data.constraints || null;
      }
    } catch (e) {
      console.warn('Failed to fetch constraints from backend:', e);
    }
    return null;
  }

  /**
   * Persist operational constraints to backend (/api/constraints)
   */
  async saveConstraints(constraints) {
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/constraints`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ constraints })
      }, 8000);
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, message: data.message || 'Operational policy constraints updated and synced to Database!' };
      }
      return { success: false, message: data.message || `Server returned HTTP ${res.status}` };
    } catch (err) {
      return { success: false, message: `Network error saving constraints: ${err.message}` };
    }
  }

  /**
   * Fetch project recovery snapshots for a month from /api/roster-backups/<monthId>
   */
  async getRosterBackups(monthId) {
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/roster-backups/${encodeURIComponent(monthId)}`, {
        method: 'GET',
        headers: this.getAuthHeaders()
      }, 7000);
      if (res.ok) {
        const data = await res.json();
        return data.backups || [];
      }
    } catch (err) {
      console.warn('Failed to fetch roster backups:', err);
    }
    return [];
  }

  /**
   * Fetch a single full recovery snapshot (including roster matrix) for preview or Excel export
   */
  async getRosterBackupDetail(monthId, backupId) {
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/roster-backups/${encodeURIComponent(monthId)}/${encodeURIComponent(backupId)}`, {
        method: 'GET',
        headers: this.getAuthHeaders()
      }, 10000);
      const data = await res.json();
      if (res.ok && data.success && data.backup) {
        return { success: true, backup: data.backup };
      }
      return { success: false, message: data.message || `Failed to load snapshot (HTTP ${res.status})` };
    } catch (err) {
      return { success: false, message: `Snapshot fetch error: ${err.message}` };
    }
  }

  /**
   * Restore a prior published roster snapshot via /api/roster-backups/restore
   */
  async restoreRosterBackup(backupId, monthId) {
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/roster-backups/restore`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ backup_id: backupId, month_id: monthId })
      }, 8000);
      const data = await res.json();
      if (res.ok && data.success && data.document) {
        this.saveLocalRoster(data.document);
        this.notifyStatusChange('synced');
        return { success: true, message: data.message, document: data.document };
      }
      return { success: false, message: data.message || `Restore failed with HTTP ${res.status}` };
    } catch (err) {
      return { success: false, message: `Restore network error: ${err.message}` };
    }
  }

  /**
   * Export database JSON backup file
   */
  exportJsonBackup(rosterDoc) {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(rosterDoc, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `rosterx_${rosterDoc._id}_mongodb_export.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  }

  /**
   * Import JSON file
   */
  async importJsonBackup(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
          const parsed = JSON.parse(e.target.result);
          if (!parsed._id || !Array.isArray(parsed.engineers)) {
            throw new Error('Invalid RosterX JSON format: Missing _id or engineers array.');
          }
          await this.saveRoster(parsed);
          resolve(parsed);
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsText(file);
    });
  }

  /**
   * Fetch live server diagnostic logs from /api/logs
   */
  async getServerLogs() {
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/logs`, {
        method: 'GET',
        headers: this.getAuthHeaders()
      }, 7000);
      if (res.ok) {
        return await res.json();
      }
    } catch (err) {
      console.warn('Failed to fetch server logs:', err);
    }
    return { success: false, logs: [] };
  }

  /**
   * Clear server logs on the backend via /api/logs/clear
   */
  async clearServerLogs() {
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/logs/clear`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({})
      }, 7000);
      if (res.ok) {
        return await res.json();
      }
    } catch (err) {
      console.warn('Failed to clear server logs:', err);
    }
    return { success: false };
  }

  // =========================================================================
  // 📢 Broadcast & Notifications API Suite
  // =========================================================================

  async getNotifications() {
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/notifications`, {
        method: 'GET',
        headers: this.getAuthHeaders()
      }, 8000);
      if (res.ok) {
        return await res.json();
      }
    } catch (err) {
      console.warn('Failed to fetch notifications:', err);
    }
    return { success: false, notifications: [], dismissed_notification_ids: [] };
  }

  async sendBroadcast(payload) {
    const base = this.getApiBase();
    const res = await this.fetchWithTimeout(`${base}/notifications/send`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    }, 12000);
    return await res.json();
  }

  async retractBroadcast(notificationId) {
    const base = this.getApiBase();
    const res = await this.fetchWithTimeout(`${base}/notifications/retract`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ notification_id: notificationId })
    }, 8000);
    return await res.json();
  }

  async dismissNotification(notificationId, dismissAll = false) {
    const base = this.getApiBase();
    const res = await this.fetchWithTimeout(`${base}/notifications/dismiss`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ notification_id: notificationId, all: dismissAll })
    }, 8000);
    return await res.json();
  }

  async getBroadcastTemplates() {
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/broadcast/templates`, {
        method: 'GET',
        headers: this.getAuthHeaders()
      }, 8000);
      if (res.ok) {
        return await res.json();
      }
    } catch (err) {
      console.warn('Failed to fetch broadcast templates:', err);
    }
    return { success: false, templates: [] };
  }

  async saveBroadcastTemplate(payload) {
    const base = this.getApiBase();
    const res = await this.fetchWithTimeout(`${base}/broadcast/templates`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    }, 8000);
    return await res.json();
  }

  async deleteBroadcastTemplate(templateId) {
    const base = this.getApiBase();
    const res = await this.fetchWithTimeout(`${base}/broadcast/templates/delete`, {
      method: 'POST',
      headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id: templateId })
    }, 8000);
    return await res.json();
  }

  // =========================================================================
  // SWAP CARRY-FORWARD LEDGER API (/api/swap-carry-forwards)
  // =========================================================================

  async getSwapCarryForwards(monthId) {
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/swap-carry-forwards/${encodeURIComponent(monthId)}`, {
        method: 'GET',
        headers: this.getAuthHeaders()
      }, 8000);
      if (res.ok) {
        return await res.json();
      }
      return { success: false, month_id: monthId, carried_in: [], carried_out: [] };
    } catch (err) {
      console.warn('Failed to fetch swap carry-forwards:', err);
      return { success: false, month_id: monthId, carried_in: [], carried_out: [], message: err.message };
    }
  }

  async saveSwapCarryForwards(items) {
    const base = this.getApiBase();
    const payload = Array.isArray(items) ? { items } : items;
    try {
      const res = await this.fetchWithTimeout(`${base}/swap-carry-forwards`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      }, 10000);
      return await res.json();
    } catch (err) {
      console.warn('Failed to save swap carry-forwards:', err);
      return { success: false, message: err.message || 'Network error' };
    }
  }

  async updateSwapCarryForwardStatus(carryId, status) {
    const base = this.getApiBase();
    try {
      const res = await this.fetchWithTimeout(`${base}/swap-carry-forwards/status`, {
        method: 'POST',
        headers: this.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ carry_id: carryId, status })
      }, 8000);
      return await res.json();
    } catch (err) {
      console.warn('Failed to update swap carry-forward status:', err);
      return { success: false, message: err.message || 'Network error' };
    }
  }
}
