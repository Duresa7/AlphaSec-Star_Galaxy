// Seeded by supabase/seed.sql.
export const SEEDED_PASSWORD = 'LocalPassw0rd!';

export const accounts = {
  member: {
    id: '00000000-0000-4000-8000-000000000001',
    email: 'member@example.com',
    displayName: 'Test Member',
  },
  galaxyMember: {
    id: '00000000-0000-4000-8000-000000000002',
    email: 'galaxy-member@example.com',
    displayName: 'Test Galaxy Member',
  },
  admin: {
    id: '00000000-0000-4000-8000-000000000003',
    email: 'admin@example.com',
    displayName: 'Test Admin',
  },
  bossman: {
    id: '00000000-0000-4000-8000-000000000004',
    email: 'bossman@example.com',
    displayName: 'Test Bossman',
  },
  googleMember: {
    id: '00000000-0000-4000-8000-000000000005',
    email: 'google-member@example.com',
    displayName: 'Test Google Member',
  },
} as const;
