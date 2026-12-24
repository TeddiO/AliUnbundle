(() => {
    const defaults = globalThis.AliUnbundleDefaults;
    const controls = Object.fromEntries(Object.keys(defaults).map(key => [key, document.getElementById(key)]));
    const status = document.getElementById('status');
    const normalStatus = 'Changes apply without refreshing.';
    const saved = {};
    const changesBeforeLoad = {};
    let loaded = false;

    function showStatus(message = normalStatus, error = false) {
        status.textContent = message;
        status.classList.toggle('error', error);
    }

    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;

        for (const [key, control] of Object.entries(controls)) {
            if (!Object.hasOwn(changes, key)) continue;
            const checked = changes[key].newValue !== false;
            if (!loaded) changesBeforeLoad[key] = checked;
            saved[key] = checked;
            control.checked = checked;
        }
    });

    chrome.storage.local.get(defaults, stored => {
        if (chrome.runtime.lastError) {
            showStatus('Could not load settings. Reopen the popup to retry.', true);
            return;
        }

        const values = { ...stored, ...changesBeforeLoad };

        for (const [key, control] of Object.entries(controls)) {
            control.checked = values[key] !== false;
            saved[key] = control.checked;
            control.disabled = false;

            control.addEventListener('change', () => {
                const checked = control.checked;
                control.disabled = true;

                chrome.storage.local.set({ [key]: checked }, () => {
                    const failed = !!chrome.runtime.lastError;
                    control.disabled = false;

                    if (failed) {
                        control.checked = saved[key];
                        showStatus('Could not save this setting. Try again.', true);
                        return;
                    }

                    showStatus();
                });
            });
        }

        loaded = true;
    });
})();
