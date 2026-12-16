export async function connectCatalogChrome(applicationUrl, exactTargetUrl) {
  const devtoolsUrl = process.env.CHROME_DEVTOOLS_URL || 'http://localhost:9222';
  const targets = await fetch(`${devtoolsUrl}/json/list`).then((response) => response.json());
  const page = targets.find(
    (target) =>
      target.type === 'page' &&
      (exactTargetUrl ? target.url === exactTargetUrl : target.url.startsWith(applicationUrl)),
  );
  if (!page)
    throw new Error('Open the catalog application in the isolated Chrome remote-debugging browser first.');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });

  let nextId = 0;
  const pending = new Map();
  const responses = [];
  const eventHandlers = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method) {
      for (const handler of eventHandlers.get(message.method) ?? []) void handler(message.params);
    }
    if (
      message.method === 'Network.responseReceived' &&
      /^\/api\/(?:admin\/)?catalog\//.test(new URL(message.params.response.url).pathname)
    ) {
      responses.push({
        origin: new URL(message.params.response.url).origin,
        path: new URL(message.params.response.url).pathname,
        status: message.params.response.status,
      });
    }
    if (!message.id || !pending.has(message.id)) return;
    const task = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) task.reject(new Error(`${message.error.message} (CDP ${task.method})`));
    else task.resolve(message.result);
  });

  function command(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject, method });
      socket.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (!pending.has(id)) return;
        pending.delete(id);
        reject(new Error(`Chrome command timed out: ${method}`));
      }, 30_000).unref();
    });
  }

  async function evaluate(expression) {
    const result = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails)
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }

  async function waitFor(expression, label) {
    for (let attempt = 0; attempt < 300; attempt += 1) {
      try {
        if (await evaluate(expression)) return;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (
          !message.includes('Inspected target navigated or closed') &&
          !message.includes('Execution context was destroyed') &&
          !message.includes('Object reference chain is too long') &&
          !message.includes("Cannot read properties of null (reading 'innerText')")
        ) {
          throw error;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`Timed out waiting for ${label}; API responses ${JSON.stringify(responses)}.`);
  }

  async function setField(label, value) {
    await evaluate(`(() => {
      const labelElement = Array.from(document.querySelectorAll('label')).find(item => item.innerText.trim() === ${JSON.stringify(label)});
      const field = labelElement?.control ?? document.getElementById(labelElement?.htmlFor ?? '');
      if (!field) throw new Error('Labeled field not found: ' + ${JSON.stringify(label)});
      const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(prototype, 'value').set;
      setter.call(field, ${JSON.stringify(value)});
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
  }

  async function clickText(selector, text) {
    try {
      await evaluate(`(() => {
        const element = Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(item => item.innerText.trim() === ${JSON.stringify(text)});
        if (!element) throw new Error('Control not found: ' + ${JSON.stringify(text)});
        element.click();
      })()`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Could not click ${JSON.stringify(text)}: ${detail}`, { cause: error });
    }
  }

  async function navigate(url) {
    await command('Page.navigate', { url });
  }

  async function setViewport(width, height = 800) {
    await command('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: width < 768,
    });
  }

  async function pressKey(key, code, windowsVirtualKeyCode) {
    await command('Page.bringToFront');
    await command('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode,
    });
    await command('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode,
    });
  }

  function on(method, handler) {
    eventHandlers.set(method, [...(eventHandlers.get(method) ?? []), handler]);
  }

  return {
    command,
    evaluate,
    waitFor,
    setField,
    clickText,
    navigate,
    setViewport,
    pressKey,
    on,
    responses,
    close: () => socket.close(),
  };
}
