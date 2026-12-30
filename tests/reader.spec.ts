import { expect, test, type Page } from '@playwright/test';
import type { Message } from '../src/messages';

const start = Date.UTC(2026, 11, 30, 12);
function message(id: number, content: string, ttl = 120_000): Message {
  return {
    id, content, type: 'text', channel_id: 1,
    created_at: new Date(start - 1000).toISOString(),
    expires_at: new Date(start + ttl).toISOString(),
  };
}

async function mockApi(page: Page) {
  const state = {
    messages: [message(1, 'Still here')],
    unavailable: false,
    rejectViewer: false,
    feedRequests: 0,
    summaryRequests: 0,
  };
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    const feed = url.pathname.endsWith('/messages');
    if (feed) state.feedRequests++;
    else state.summaryRequests++;
    if (state.unavailable) return route.abort();
    const viewer = url.searchParams.get('userId');
    if (viewer === '2' && state.rejectViewer) return route.fulfill({ status: 503 });
    const latest = state.messages.at(-1);
    return route.fulfill({
      headers: { 'X-Server-Time': String(start) },
      json: feed ? state.messages : [{
        id: 1, name: 'General', latest,
        unread_count: viewer === '2' ? 0 : state.messages.length,
        next_unread_expiry: viewer === '2' ? null : latest?.expires_at,
      }],
    });
  });
  return state;
}

test('expiry works offline despite clock skew, then polling recovers', async ({ page }) => {
  await page.clock.install({ time: new Date(start - 120_000) });
  const api = await mockApi(page);
  api.messages.push(message(2, 'Temporary', 3000));
  await page.goto('/');
  await expect(page.locator('article')).toHaveCount(2);
  await expect(page.locator('.badge')).toContainText('2');
  api.unavailable = true;
  await page.clock.fastForward(3500);
  await expect(page.getByText('Temporary', { exact: true })).toHaveCount(0, { timeout: 1500 });
  await expect(page.locator('article')).toContainText('Still here');
  await expect(page.locator('.channel')).toHaveAccessibleName(/Unread count unavailable$/);
  await page.locator('.badge').hover();
  await expect(page.locator('.badge-tip')).toHaveText('Unread count unavailable');
  await expect(page.locator('.warning:visible')).toBeVisible();
  expect(api.summaryRequests).toBe(2);
  api.messages = [message(3, 'Recovered')];
  api.unavailable = false;
  await page.clock.fastForward(5000);
  await expect(page.locator('article')).toContainText('Recovered');
  await expect(page.locator('.badge')).toContainText('1');
});

test('a failed viewer switch never clears or reloads the feed', async ({ page }) => {
  const api = await mockApi(page);
  await page.goto('/');
  await expect(page.locator('article')).toContainText('Still here');
  api.rejectViewer = true;
  await page.selectOption('select', '2');
  await expect(page.getByRole('button', { name: 'Retry now' })).toBeVisible();
  await expect(page.locator('article')).toHaveCount(1, { timeout: 1000 });
  await expect(page.locator('.channel')).toHaveCount(1);
  await expect(page.locator('.badge')).not.toContainText('1');
  api.rejectViewer = false;
  await page.getByRole('button', { name: 'Retry now' }).click();
  await expect(page.locator('.badge')).toHaveCount(0);
  expect(api.feedRequests).toBe(1);
});

test('mobile navigation keeps focus and lets the user retry in the list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const api = await mockApi(page);
  await page.goto('/');
  const open = page.getByRole('button', { name: 'Show channels' });
  await open.click();
  const close = page.getByRole('button', { name: 'Close channels' });
  await expect(close).toBeFocused();
  api.rejectViewer = true;
  await page.selectOption('select', '2');
  const retry = page.getByRole('button', { name: 'Retry now' });
  await expect(retry).toBeVisible();
  api.rejectViewer = false;
  await retry.click();
  await expect(retry).toBeHidden();
  await close.click();
  await expect(open).toBeFocused();
});

test('new messages follow the reader only at the end of the feed', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 490 });
  const api = await mockApi(page);
  api.messages = Array.from({ length: 8 }, (_, i) => message(i + 1, 'Update ' + i));
  await page.goto('/');
  const feed = page.locator('.feed');
  await expect(page.locator('article')).toHaveCount(8);
  await feed.evaluate(el => el.scrollTop = el.scrollHeight);
  api.messages.push(message(9, 'Next'));
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('article').last()).toContainText('Next');
  await expect(page.locator('article').last()).toBeInViewport({ ratio: 0.95 });
  await feed.evaluate(el => el.scrollTop = 0);
  api.messages.push(message(10, 'Latest'));
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('article')).toHaveCount(10);
  await expect(feed).toHaveJSProperty('scrollTop', 0);
});

test('simultaneous expiry refreshes the count once before the next poll', async ({ page }) => {
  await page.clock.install({ time: new Date(start + 120_000) });
  const api = await mockApi(page);
  api.messages.push(message(2, 'Second', 3000), message(3, 'Third', 3000));
  await page.goto('/');
  await expect(page.locator('article')).toHaveCount(3);
  await expect(page.locator('.badge')).toContainText('3');
  api.messages = api.messages.slice(0, 1);
  await page.clock.fastForward(3200);
  await expect(page.locator('.badge')).toContainText('1', { timeout: 1000 });
  await expect(page.locator('.preview')).toHaveText('Still here');
  expect(api.summaryRequests).toBe(2);
  expect(api.feedRequests).toBe(1);
});

test('returning to a sleeping tab rechecks deadlines without a network response', async ({ page }) => {
  await page.clock.install({ time: new Date(start) });
  const api = await mockApi(page);
  await page.goto('/');
  await expect(page.locator('article')).toHaveCount(1);
  api.unavailable = true;
  await page.clock.pauseAt(new Date(start + 4000));
  await page.clock.setSystemTime(new Date(start + 3600_000));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.clock.runFor(50);
  await expect(page.locator('article')).toHaveCount(0);
  await expect(page.locator('.preview')).toHaveText('Preview expired');
});

test('unread hints follow the viewer and work with hover, Tab and Escape', async ({ page }) => {
  const api = await mockApi(page);
  await page.goto('/');
  const channel = page.getByRole('button', { name: /General/ });
  const hint = page.locator('.badge-tip');
  await expect(channel).toHaveAccessibleName('General Still here 1 unread message');
  await expect(hint).toBeHidden();
  await page.keyboard.press('Tab');
  await expect(channel).toBeFocused();
  await expect(hint).toHaveText('1 unread message');
  await page.keyboard.press('Escape');
  await expect(hint).toBeHidden();
  await expect(channel).toBeFocused();
  await page.keyboard.press('Tab');
  await channel.locator('.badge').hover();
  await expect(hint).toHaveText('1 unread message');
  api.messages.push(message(2, 'Update'), message(3, 'Next'));
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(hint).toHaveText('3 unread messages');
  await hint.hover();
  await expect(hint).toBeVisible();
  await page.locator('.feed').hover();
  await expect(hint).toBeHidden();
  await channel.click();
  await expect(channel).toHaveAccessibleName('General Next 3 unread messages');
  await page.selectOption('select', '2');
  await expect(channel.locator('.badge')).toHaveCount(0);
  await expect(channel).toHaveAccessibleName('General Next');
});

test('the feed follows updates after resizing an open mobile menu to desktop', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 490 });
  const api = await mockApi(page);
  await page.goto('/');
  await expect(page.locator('article')).toHaveCount(1);
  await page.getByRole('button', { name: 'Show channels' }).click();
  await expect(page.locator('.feed')).toBeHidden();
  api.messages = Array.from({ length: 10 }, (_, i) => message(i + 1, 'Update ' + i));
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('article')).toHaveCount(10);
  await page.setViewportSize({ width: 960, height: 490 });
  await expect(page.locator('article').last()).toBeInViewport({ ratio: 0.95 });
});

const pixel = {
  contentType: 'image/gif',
  body: Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'),
};

test('images load once across polls and disappear at expiry while offline', async ({ page }) => {
  await page.clock.install({ time: new Date(start) });
  const api = await mockApi(page);
  api.messages.push({ ...message(2, '', 8000), type: 'image', content: null });
  let requests = 0;
  await page.route('**/api/messages/2/image', route => {
    requests++;
    return route.fulfill(pixel);
  });
  await page.goto('/');
  const image = page.getByRole('img', { name: 'Shared image' });
  await expect(image).toHaveJSProperty('naturalWidth', 1);
  await expect(page.locator('.preview')).toHaveText('Image');
  api.messages.push(message(3, 'New text'));
  await page.clock.fastForward(5100);
  await expect(page.locator('article').last()).toContainText('New text');
  expect(requests).toBe(1);
  await page.context().setOffline(true);
  api.unavailable = true;
  await page.clock.fastForward(3100);
  await expect(image).toHaveCount(0);
  await expect(page.locator('article')).toHaveCount(2);
});

test('a failed image can be retried without refreshing the feed', async ({ page }) => {
  const api = await mockApi(page);
  api.messages.push({ ...message(2, ''), type: 'image', content: null });
  await page.route('**/api/messages/2/image', route => route.fulfill(pixel));
  await page.route('**/api/messages/2/image', route => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto('/');
  await page.getByRole('button', { name: /Retry image/ }).click();
  await expect(page.getByRole('img')).toHaveJSProperty('naturalWidth', 1);
  expect(api.feedRequests).toBe(1);
});

for (const width of [390, 1360]) {
  test(`only nearby attachments load and remain mounted across polls at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const api = await mockApi(page);
    api.messages = Array.from({ length: 20 }, (_, i) => ({
      ...message(i + 1, ''), type: 'image', content: null,
    }));
    const requests: string[] = [];
    await page.route('**/api/messages/*/image', route => {
      requests.push(route.request().url());
      return route.fulfill(pixel);
    });
    await page.goto('/');
    const feed = page.locator('.feed');
    const cards = feed.locator('article');
    await expect(cards.last().locator('img')).toHaveJSProperty('naturalWidth', 1);
    await expect(cards.last()).toBeInViewport({ ratio: 0.95 });
    await expect(cards.first().locator('img')).toHaveCount(0);
    expect(requests.length).toBeLessThanOrEqual(6);

    await feed.evaluate(el => el.scrollTop = 0);
    await expect(cards.first().locator('img')).toHaveJSProperty('naturalWidth', 1);
    api.messages.push(message(21, 'New text'));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(cards.last()).toContainText('New text');
    await expect(feed).toHaveJSProperty('scrollTop', 0);
    await feed.evaluate(el => el.scrollTop = el.scrollHeight);
    await expect(cards.nth(19).locator('img')).toHaveJSProperty('naturalWidth', 1);
    expect(requests.length).toBeLessThan(20);
    expect(new Set(requests).size).toBe(requests.length);
  });
}

test('late images keep the feed height stable at the bottom and while reading', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 650 });
  const api = await mockApi(page);
  api.messages = Array.from({ length: 12 }, (_, i) => ({
    ...message(i + 1, ''), type: 'image', content: null,
  }));
  let release!: () => void;
  const pending = new Promise<void>(resolve => release = resolve);
  await page.route('**/api/messages/*/image', async route => {
    await pending;
    await route.fulfill(pixel);
  });
  await page.goto('/');
  const feed = page.locator('.feed');
  await expect(feed.locator('article').last().locator('img')).toHaveCount(1);
  await expect.poll(() => feed.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(2);
  const height = await feed.evaluate(el => el.scrollHeight);
  await feed.evaluate(el => el.scrollTop = 100);
  await expect(feed.locator('article').first().locator('img')).toHaveCount(1);
  release();
  await expect(feed.locator('img').first()).toHaveJSProperty('naturalWidth', 1);
  await expect(feed.locator('img').last()).toHaveJSProperty('naturalWidth', 1);
  await expect(feed).toHaveJSProperty('scrollHeight', height);
  await expect(feed).toHaveJSProperty('scrollTop', 100);
});
