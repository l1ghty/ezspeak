// The "Relay room" option on the create form, and what has to survive a
// reload (which empties, and therefore re-creates, a room with one user).
import { test, expect } from '@playwright/test';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { loadConfig } = require('../../server/config.js');
const { createApp } = require('../../server/app.js');

const uniq = (p) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const instances = [];

async function start(env = {}) {
  const config = loadConfig({
    PORT: '0', STUN_URLS: '', MAX_CONNECTIONS_PER_IP: '200', MAX_SERVERS_PER_IP: '200', CONNECT_RATE_PER_IP: '1000',
    TURN_URLS: 'turn:127.0.0.1:9', TURN_USERNAME: 'u', TURN_CREDENTIAL: 'p', ...env,
  });
  const app = createApp(config, { log: { log() {}, warn() {}, error() {} } });
  instances.push(app);
  return `http://127.0.0.1:${await app.listen(0)}`;
}

let base;
test.beforeAll(async () => { base = await start(); });
test.afterAll(async () => { for (const i of instances) await i.close(); });

async function newPage(browser, baseURL = base) {
  const context = await browser.newContext({ baseURL, permissions: ['microphone'] });
  return context.newPage();
}

async function submitForm(page, room, { name = 'alice', password = '', relay = false } = {}) {
  await page.goto('/');
  await page.locator('#username-input').fill(name);
  await page.locator('#server-input').fill(room);
  await page.locator('#password-input-landing').fill(password);
  await page.locator('#relay-create-check').setChecked(relay);
  await page.locator('#join-form button[type="submit"]').click();
  await expect(page.locator('#current-channel-title')).toContainText('Lobby', { timeout: 10000 });
}

async function reload(page) {
  await page.reload();
  await expect(page.locator('#current-channel-title')).toContainText('Lobby', { timeout: 10000 });
}

const roomState = (page) => page.evaluate(() => ({
  relayOnly: serverState.relayOnly, hasPassword: serverState.hasPassword, localRelay: isRelayOnly(),
}));

test('ticking the box creates a relay room that stays one after a reload', async ({ browser }) => {
  const page = await newPage(browser);
  await submitForm(page, uniq('made'), { relay: true });
  expect(await roomState(page)).toEqual({ relayOnly: true, hasPassword: false, localRelay: true });
  await expect(page.locator('#privacy-badge')).toBeVisible();
  await expect(page.locator('#share-modal')).toBeVisible();
  expect(await page.locator('#share-url-input').inputValue()).not.toContain('relay');
  await reload(page);
  expect(await roomState(page)).toEqual({ relayOnly: true, hasPassword: false, localRelay: true });
  await page.context().close();
});

test('leaving the box unticked creates a normal room', async ({ browser }) => {
  const page = await newPage(browser);
  await submitForm(page, uniq('plain'));
  expect(await roomState(page)).toEqual({ relayOnly: false, hasPassword: false, localRelay: false });
  await page.context().close();
});

test('asking for relay in an existing direct room still hides your own IP', async ({ browser }) => {
  const room = uniq('exists');
  const owner = await newPage(browser);
  await submitForm(owner, room);
  const guest = await newPage(browser);
  await submitForm(guest, room, { name: 'bob', relay: true });
  expect(await roomState(guest)).toEqual({ relayOnly: false, hasPassword: false, localRelay: true });
  await expect(guest.locator('#chat-messages')).toContainText('is not relay-only');
  await expect(guest.locator('#privacy-badge')).toBeVisible();
  await owner.context().close(); await guest.context().close();
});

test('a password room does not lose its password on reload', async ({ browser }) => {
  const room = uniq('pw');
  const page = await newPage(browser);
  await submitForm(page, room, { password: 'hunter2', relay: true });
  await reload(page);
  expect(await roomState(page)).toEqual({ relayOnly: true, hasPassword: true, localRelay: true });
  const stranger = await newPage(browser);
  await stranger.goto(`/server/${room}?username=eve`);
  await expect(stranger.locator('#password-modal')).toBeVisible({ timeout: 10000 });
  await page.context().close(); await stranger.context().close();
});

test('a relay room opened from a password room keeps the password', async ({ browser }) => {
  const page = await newPage(browser);
  const room = uniq('move');
  await submitForm(page, room, { password: 'hunter2' });
  await page.evaluate(() => createRelayRoom());
  await page.waitForURL(new RegExp(`/server/${room}-relay-[a-z0-9]{4}$`));
  await expect(page.locator('#current-channel-title')).toContainText('Lobby', { timeout: 10000 });
  expect(await roomState(page)).toEqual({ relayOnly: true, hasPassword: true, localRelay: true });
  await page.context().close();
});

test('leaving the server forgets the relay choice and the password', async ({ browser }) => {
  const page = await newPage(browser);
  const room = uniq('leave');
  await submitForm(page, room, { password: 'hunter2', relay: true });
  await page.locator('#share-modal-close').click();
  await page.locator('#leave-server-btn').click();
  await page.locator('#confirm-modal-ok').click();
  await page.waitForURL(`${base}/`);
  await page.goto(`/server/${room}`);
  await expect(page.locator('#current-channel-title')).toContainText('Lobby', { timeout: 10000 });
  expect(await roomState(page)).toEqual({ relayOnly: false, hasPassword: false, localRelay: false });
  await page.context().close();
});

test('turning relay off warns the others that their IP is visible', async ({ browser }) => {
  const room = uniq('off');
  const owner = await newPage(browser);
  await submitForm(owner, room, { relay: true });
  await owner.locator('#share-modal-close').click();
  const guest = await newPage(browser);
  await submitForm(guest, room, { name: 'bob' });
  await owner.locator('#set-pw-btn-header').click();
  await owner.locator('#relay-only-check').uncheck();
  await owner.locator('#set-pw-form button[type="submit"]').click();
  await expect(guest.locator('#chat-messages')).toContainText('Relay mode was turned off');
  await expect(guest.locator('#privacy-badge')).toBeHidden();
  await expect(owner.locator('#privacy-badge')).toBeHidden();
  await owner.context().close(); await guest.context().close();
});

test('the option is disabled without TURN and pre-ticked on a relay-only host', async ({ browser }) => {
  const none = await newPage(browser, await start({ TURN_URLS: '', TURN_USERNAME: '', TURN_CREDENTIAL: '' }));
  await none.goto('/');
  await expect(none.locator('#relay-create-check')).toBeDisabled();
  await expect(none.locator('#relay-create-check')).not.toBeChecked();
  const forced = await newPage(browser, await start({ FORCE_RELAY: 'true' }));
  await forced.goto('/');
  await expect(forced.locator('#relay-create-check')).toBeDisabled();
  await expect(forced.locator('#relay-create-check')).toBeChecked();
  await none.context().close(); await forced.context().close();
});
