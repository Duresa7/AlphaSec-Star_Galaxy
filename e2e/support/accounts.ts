// Seeded by supabase/seed.sql.
export const SEEDED_PASSWORD = 'LocalPassw0rd!';

export const accounts = {
  member: { email: 'member@example.com', displayName: 'Test Member' },
  galaxyMember: { email: 'galaxy-member@example.com', displayName: 'Test Galaxy Member' },
  admin: { email: 'admin@example.com', displayName: 'Test Admin' },
  bossman: { email: 'bossman@example.com', displayName: 'Test Bossman' },
  googleMember: { email: 'google-member@example.com', displayName: 'Test Google Member' },
} as const;
