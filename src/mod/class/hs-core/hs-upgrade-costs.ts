import { HSModuleRegistry } from './module/hs-module-registry';
import { HSUI } from './hs-ui';
import { HSUtils } from '../hs-utils/hs-utils';
import { escapeHtml } from '../hs-utils/hs-escape';
import { upgradeCosts, type UpgradeCostCategory, type UpgradeCostRow } from './gds/hs-upgrade-costs';
import css from 'inline:../../resource/css/module/hs-upgrade-costs.css';

const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });

// Purple descriptions in the game are flavor text. Its effect templates need live interpolation.
const purpleEffects: Record<string, string> = {
    aries: 'Speeds up all three bars based on lifetime Ambrosia, Red Ambrosia and Purple Ambrosia digits.',
    taurus: 'Divides taxes.',
    gemini: 'Awards blue and red bar points when the purple bar fills.',
    cancer: 'Awards purple bar points when the blue or red bar fills.',
    leo: 'Grants Ambrosia Luck per unassigned Blueberry when at least five are unassigned.',
    virgo: 'Increases Salvage per assigned Blueberry.',
    libra: 'Unlocks overflow reactions in the Encabulator.',
    scorpio: 'Uses more blue bar points to produce more purple bar points per reaction.',
    sagittarius: 'Unlocks and improves the Horseshoe rune for all three Luck stats.',
    capricorn: 'Unlocks the Horse Shoe talisman and improves the Antiquities of Ant God coefficient.',
    aquarius: 'Improves the Ascension Speed exponent of the global cube multiplier with One Mind.',
    pisces: 'Starts Singularities with Platonic BETA.',
    redAmbrosiaReduction: 'Reduces the Red Ambrosia needed for synthesis.',
    purpleHoneyReduction: 'Reduces the Purple Honey needed for synthesis.',
    subatomicShavings: 'Grants Quarks on synthesis.',
    exceptionalLieGroup: 'Grants Octeract production on synthesis.',
    tutorial: 'Speeds up the blue and red bars.',
    purpleEfficiency: 'Increases Purple Honey per extraction.',
    purpleHoneyLuck: 'Increases Purple Honey Luck.',
    purpleHalfLife: 'Increases Encabulator speed.',
    paperweight: 'Grants achievement points.',
    purpleCapacityExpander: 'Increases blue and red bar point storage.',
    purpleHoneyRequirementReduction: 'Reduces the points needed to fill the purple bar.',
    obtainium: 'Multiplies Obtainium gain.',
    offerings: 'Multiplies Offering gain.',
    purpleQuarkGain: 'Grants Quarks from Purple Honey extractions.',
    lifetimeHoneyAmbrosia: 'Speeds up the blue bar based on lifetime Purple Honey.',
    lifetimeHoneyRedAmbrosia: 'Speeds up the red bar based on lifetime Purple Honey.',
};

function purpleEffect(key: string): string {
    if (key.startsWith('lifetimeHoney') && !purpleEffects[key]) {
        const stat = key.slice('lifetimeHoney'.length).replace(/([a-z])([A-Z])/g, '$1 $2').replace('ELOSpeed', 'ELO Speed');
        return `Boosts ${stat} based on lifetime Purple Honey.`;
    }
    return purpleEffects[key.replace(/\d+$/, '')];
}

function amount(value: number): string {
    if (value === 0) return '0';
    if (!Number.isFinite(value)) return '∞';
    return value >= 1e12 || value < 0.001 ? value.toExponential(5).replace('e+', 'e') : numberFormat.format(value);
}

function extras(costs: Record<string, number> = {}): string {
    const labels: Record<string, string> = {
        quarks: 'Quarks', octeracts: 'Octeracts', redAmbrosia: 'Red Ambrosia', purpleHoney: 'Purple Honey',
    };
    return Object.entries(costs).filter(([, value]) => value > 0)
        .map(([currency, value]) => `+ ${amount(value)} ${labels[currency]}`).join('  ·  ');
}

function plainText(text: string): string {
    return text.replace(/<<[^|]*\|([^>]+)>>/g, '$1').replace(/<[^>]+>/g, ' ')
        .replace(/num:\(\(([^)]+)\)\)/g, '$1').replace(/\s+/g, ' ').trim();
}

function equivalent(cost: number, rates: UpgradeCostCategory['rates'], summary = false): string {
    if (!rates || !cost) return '';
    const red = cost * rates.craftRedAmbrosiaCost;
    const honey = cost * rates.craftPurpleHoneyCost;
    if (!Number.isFinite(red) || !Number.isFinite(honey)) return '';
    return `<small class="hs-cost-equivalent">${summary ? 'At current rates' : '≈'} ${amount(red)} rAmb · ${amount(honey)} Honey</small>`;
}

async function renderRow(row: UpgradeCostRow, rates: UpgradeCostCategory['rates']): Promise<string> {
    const key = row.translation.split('.').pop()!;
    const [translated, description] = await Promise.all([
        HSUtils.getGameTranslation(row.translation + '.name'),
        row.detail ?? (row.translation.startsWith('purple')
            ? purpleEffect(key) : HSUtils.getGameTranslation(row.translation + '.description')),
    ]);
    const fallback = key.replace(/([a-z])([A-Z])/g, '$1 $2');
    const name = escapeHtml(plainText(translated || fallback));
    const detail = description && !description.includes('{{') ? escapeHtml(plainText(description)) : '';
    const maxed = row.level >= row.max;
    const extra = extras(row.extra);
    return `<tr class="${maxed ? 'is-maxed' : ''}">
        <td>${detail ? `<details><summary>${name}</summary><div>${detail}</div></details>` : name}</td>
        <td>${numberFormat.format(row.level)} <span>/ ${numberFormat.format(row.max)}</span></td>
        <td title="${row.cost}">${maxed ? '✓ Maxed' : amount(row.cost)}
            ${equivalent(row.cost, rates)}
            ${extra ? `<small>${extra}</small>` : ''}</td>
    </tr>`;
}

async function renderCategory(category: UpgradeCostCategory): Promise<string> {
    const groups = await Promise.all(category.groups.map(async group => {
        const rows = await Promise.all(group.rows.map(row => renderRow(row, category.rates)));
        const heading = category.groups.length > 1
            ? `<tr class="hs-cost-group"><th colspan="3">${group.label}</th></tr>` : '';
        return `<tbody>${heading}${rows.join('')}</tbody>`;
    }));
    const extra = extras(category.extra);
    return `<div class="hs-cost-summary">
        <div>Total to max <strong title="${category.total}">${amount(category.total)} ${category.name}</strong>
            ${equivalent(category.total, category.rates, true)}
            ${extra ? `<small>${extra}</small>` : ''}
        </div>
        <div>${category.maxed} / ${category.count} maxed</div>
    </div>
    <div class="hs-cost-scroll hs-scrollbar-themed">
        <table><thead><tr><th>Upgrade</th><th>Purchased / cap</th><th>Cost to max</th></tr></thead>
        ${groups.join('')}</table>
        ${category.maxed === category.count ? '<p>All upgrades maxed</p>' : ''}
    </div>`;
}

/**
 * Class: HSUpgradeCosts
 * IsExplicitHSModule: No
 * Description: Shows the remaining cost of each upgrade from one save snapshot in Tools.
 * Author: Ferlieloi
 */
export class HSUpgradeCosts {
    static #opening = false;

    static async open(): Promise<void> {
        if (this.#opening) return;
        this.#opening = true;
        try {
            const api = HSModuleRegistry.getModule('HSGameDataAPI');
            const ui = HSModuleRegistry.getModule('HSUI');
            if (!ui || !api || !await api.getForcedGameData()) {
                await HSUI.Notify('Upgrade Costs could not read the save.', { notificationType: 'error' });
                return;
            }
            const categories = upgradeCosts(api);
            const screens = await Promise.all(categories.map(renderCategory));
            HSUI.injectStyle(css, 'hs-upgrade-costs-style');
            await ui.Modal({
                title: 'Upgrade Costs',
                bodyClass: 'hs-upgrade-costs',
                styles: { width: 'min(780px, 95vw)', height: 'min(680px, 88vh)' },
                htmlContent: `<div class="hs-cost-nav">
                    ${categories.map(c => `<button type="button" aria-pressed="false">${c.name}</button>`).join('')}
                    <label><input type="checkbox"> Hide maxed</label>
                </div><div class="hs-cost-view"></div>`,
                onBeforeShow(modal) {
                    const view = modal.querySelector<HTMLElement>('.hs-cost-view')!;
                    const buttons = modal.querySelectorAll<HTMLButtonElement>('.hs-cost-nav button');
                    const hide = modal.querySelector<HTMLInputElement>('.hs-cost-nav input')!;
                    hide.onchange = () => view.classList.toggle('hide-maxed', hide.checked);
                    const select = (index: number) => {
                        buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
                        view.innerHTML = screens[index];
                    };
                    buttons.forEach((button, i) => button.onclick = () => select(i));
                    select(0);
                },
            });
        } catch (error) {
            console.error('Upgrade Costs', error);
            await HSUI.Notify('Could not open Upgrade Costs.', { notificationType: 'error' });
        } finally {
            this.#opening = false;
        }
    }
}
