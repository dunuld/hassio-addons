import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { VacationAccount } from '../../../shared/api-types';
import { formatDate, formatDays } from '../core/format';

/** Urlaubskonto eines Jahres: Rest groß, darunter Anspruch, genommen, geplant und Übertrag. */
@Component({
  selector: 'app-vacation-summary',
  imports: [RouterLink],
  template: `
    @let a = account();
    <span class="label">Urlaub {{ a.year }}</span>
    @if (configured()) {
      <strong class="num rest" [class.negative]="a.remainingDays < 0"
        >{{ days(a.remainingDays) }} {{ unit(a.remainingDays) }} übrig</strong
      >
      <span class="detail num">
        @if (a.openingFrom) {
          Resturlaub ab {{ date(a.openingFrom) }}: {{ days(a.entitlementDays) }}
        } @else {
          Anspruch {{ days(a.entitlementDays) }}
        }
        @if (a.carryoverDays) {
          + {{ days(a.carryoverDays) }} Übertrag
        }
        · genommen {{ days(a.takenDays) }} · geplant {{ days(a.plannedDays) }}
      </span>
      @if (a.carryoverExpiredDays) {
        <span class="hint muted"
          >{{ days(a.carryoverExpiredDays) }} {{ unit(a.carryoverExpiredDays) }} Übertrag nach dem
          {{ date(a.carryoverExpiresOn!) }} verfallen</span
        >
      } @else if (a.carryoverOpenDays && a.carryoverExpiresOn) {
        <span class="hint warn"
          >{{ days(a.carryoverOpenDays) }} {{ unit(a.carryoverOpenDays) }} Übertrag nur bis
          {{ date(a.carryoverExpiresOn) }} nutzbar</span
        >
      }
    } @else {
      <span class="detail muted"
        >Kein Urlaubsanspruch hinterlegt –
        <a routerLink="/settings">Einstellungen</a>
      </span>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
    .label,
    .detail {
      font-size: 0.8rem;
      color: var(--app-text-secondary);
    }
    .rest {
      font-size: 1.15rem;
      font-weight: 500;
    }
    .hint {
      font-size: 0.8rem;
    }
    .hint.warn {
      color: var(--app-warning-text);
    }
  `,
})
export class VacationSummaryComponent {
  readonly account = input.required<VacationAccount>();

  /** Resturlaub zum Start, Anspruch, Übertrag oder Urlaubstage vorhanden */
  readonly configured = computed(() => {
    const a = this.account();
    return !!(
      a.openingFrom ||
      a.entitlementDays ||
      a.carryoverDays ||
      a.takenDays ||
      a.plannedDays
    );
  });

  readonly days = formatDays;
  readonly date = formatDate;

  unit(days: number): string {
    return Math.abs(days) === 1 ? 'Tag' : 'Tage';
  }
}
