'use client';
import { I } from '@/components/ui/icons';

// Sidebar navigation, grouped exactly as the locked admin preview.
// Tuple: [id, label, href, icon, dashboardCountKey?, badgeTone?]
export const NAV = [
  ['MAIN', [['dashboard', 'Dashboard', '/dashboard', I.grid]]],
  ['CONTENT', [
    ['add-content', 'Add Content', '/add-content', I.plus],
    ['library', 'Library', '/library', I.film, 'library', 'amber'],
    ['discover', 'Discover', '/discover', I.compass],
    ['rows', 'Rows', '/rows', I.rows],
    ['requests', 'Requests', '/requests', I.inbox, 'requests', 'cyan'],
  ]],
  ['MEDIA', [
    ['media-server', 'Media Server', '/media-server', I.server],
    ['api-keys', 'API Keys', '/api-keys', I.key, 'apiKeys', ''],
    ['auto-post', 'Auto Post', '/auto-post', I.send],
  ]],
  ['SITE', [
    ['site-seo', 'Site / SEO', '/site-seo', I.globe],
  ]],
  ['SYSTEM', [
    ['security', 'Security', '/security', I.shield],
    ['system-backup', 'System / Backup', '/system-backup', I.backup],
  ]],
];
