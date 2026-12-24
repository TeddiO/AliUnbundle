const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const keys = ['redirectBundles', 'redirectSuperDeals', 'hideAds', 'hideGifts'];

function fixture(saved = {}) {
    const controls = Object.fromEntries(keys.map(key => [key, {
        checked: false,
        disabled: true,
        addEventListener(type, callback) { this[type] = callback; }
    }]));
    const status = { textContent: '', classList: { toggle() {} } };
    const writes = [];
    let load, update, complete;
    const chrome = {
        runtime: {},
        storage: {
            local: {
                get(defaults, callback) {
                    load = error => {
                        chrome.runtime.lastError = error;
                        callback({ ...defaults, ...saved });
                        delete chrome.runtime.lastError;
                    };
                },
                set(values, callback) {
                    writes.push({ ...values });
                    complete = error => {
                        chrome.runtime.lastError = error;
                        if (!error) {
                            Object.assign(saved, values);
                            update(Object.fromEntries(Object.entries(values).map(([key, newValue]) => [key, { newValue }])), 'local');
                        }
                        callback();
                        delete chrome.runtime.lastError;
                    };
                }
            },
            onChanged: { addListener(callback) { update = callback; } }
        }
    };
    const context = vm.createContext({ chrome, document: { getElementById: id => controls[id] || status } });
    vm.runInContext(read('settings.js'), context);
    vm.runInContext(read('popup.js'), context);

    return {
        controls, status, writes,
        load: error => load(error),
        complete: error => complete(error),
        update: (changes, area = 'local') => update(changes, area)
    };
}

test('manifest wires the popup and shared settings into the extension', () => {
    assert.equal(manifest.action.default_popup, 'popup.html');
    assert.ok(manifest.permissions.includes('storage'));
    assert.deepEqual(manifest.content_scripts[0].js, ['settings.js', 'content.js']);
    const html = read(manifest.action.default_popup);
    for (const key of keys) assert.ok(html.includes('id="' + key + '"'));
    for (const file of ['settings.js', 'popup.js', 'popup.css']) assert.ok(html.includes(file));
    for (const file of Object.values(manifest.icons)) assert.ok(fs.existsSync(path.join(root, file)));
});

test('popup loads stored preferences and saves only the switched feature', () => {
    const f = fixture({ hideAds: false });
    assert.ok(Object.values(f.controls).every(control => control.disabled));
    f.load();
    assert.equal(f.controls.hideAds.checked, false);
    for (const key of keys.filter(key => key !== 'hideAds')) assert.equal(f.controls[key].checked, true);

    f.controls.redirectBundles.checked = false;
    f.controls.redirectBundles.change();
    assert.equal(f.controls.redirectBundles.disabled, true);
    assert.deepEqual(f.writes, [{ redirectBundles: false }]);
    f.complete();
    assert.equal(f.controls.redirectBundles.disabled, false);
    assert.equal(f.controls.redirectBundles.checked, false);
    assert.equal(f.controls.redirectSuperDeals.checked, true);
});

test('popup handles live storage changes and restores a switch when saving fails', () => {
    const f = fixture();
    f.update({ hideGifts: { newValue: false } });
    f.load();
    assert.equal(f.controls.hideGifts.checked, false);

    f.controls.hideGifts.checked = true;
    f.controls.hideGifts.change();
    f.complete({ message: 'Storage failed' });
    assert.equal(f.controls.hideGifts.checked, false);
    assert.equal(f.controls.hideGifts.disabled, false);
    assert.match(f.status.textContent, /could not save/i);

    f.update({ hideGifts: { newValue: true } });
    assert.equal(f.controls.hideGifts.checked, true);
});

test('popup does not allow editing when preferences cannot load', () => {
    const f = fixture();
    f.load({ message: 'Storage unavailable' });
    assert.ok(Object.values(f.controls).every(control => control.disabled));
    assert.match(f.status.textContent, /could not load/i);
});
