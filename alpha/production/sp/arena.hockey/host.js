class Host {
  constructor(sp) {
    this.sp = sp; // Reference to ArenaSP (provides this.address and this.notify)
    this.subscribers = new Map(); // address -> { address, role, name, meta, subscribedAt }
  }

  /**
   * Registers or updates an SP subscription (broadcaster, commentator, promoter, arbiter, etc.).
   */
  subscribe(address, { role = 'broadcaster', name = '', meta = {} } = {}) {
    if (!address) return null;

    const entry = {
      address,
      role,
      name: name || address,
      meta,
      subscribedAt: Date.now()
    };

    this.subscribers.set(address, entry);
    return entry;
  }

  /**
   * Removes an SP from the broadcast registry.
   */
  unsubscribe(address) {
    return this.subscribers.delete(address);
  }

  /**
   * Lists subscribed SPs, optionally filtered by role (e.g., 'broadcaster', 'commentator').
   */
  list(role = null) {
    const all = Array.from(this.subscribers.values());
    if (!role) return all;
    return all.filter((entry) => entry.role === role);
  }

  /**
   * Broadcasts an event to all subscribed SPs (or only those matching `roles` if provided).
   */
  broadcast(eventId, data, roles = null) {
    const roleSet = Array.isArray(roles) ? new Set(roles) : null;
    let delivered = 0;

    for (const entry of this.subscribers.values()) {
      if (roleSet && !roleSet.has(entry.role)) continue;
      this.sp.notify(this.sp.address, entry.address, eventId, data);
      delivered += 1;
    }

    return delivered;
  }

  get count() {
    return this.subscribers.size;
  }
}

module.exports = { Host };