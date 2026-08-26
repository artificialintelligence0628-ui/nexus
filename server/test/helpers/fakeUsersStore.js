export function createFakeUsersStore(seed = []) {
  const users = [...seed];
  let counter = users.length;
  return {
    async createUser({ merchantId, email, passwordHash, fullName, role = "owner" }) {
      const record = {
        id: `user_${++counter}`,
        merchant_id: merchantId,
        email: email.toLowerCase(),
        password_hash: passwordHash,
        full_name: fullName,
        role,
        email_verified_at: null,
        created_at: new Date().toISOString(),
      };
      users.push(record);
      return record;
    },
    async getUserByEmail(email) {
      return users.find((u) => u.email === email.toLowerCase()) || null;
    },
    async getUserById(id) {
      return users.find((u) => u.id === id) || null;
    },
    async updatePasswordHash(userId, passwordHash) {
      const record = users.find((u) => u.id === userId);
      if (!record) return undefined;
      record.password_hash = passwordHash;
      return { id: record.id, email: record.email };
    },
    async markEmailVerified(userId) {
      const record = users.find((u) => u.id === userId);
      if (!record) return undefined;
      record.email_verified_at = new Date().toISOString();
      return record;
    },
    _all() {
      return users;
    },
  };
}
