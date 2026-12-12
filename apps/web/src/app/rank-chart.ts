import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

export type RankChartData = {
  station: string;
  /** tone: main 主要數值、alt 同期另一項（出站）、compare 對照期。 */
  bars: { label: string; value: number | null; empty?: string; tone?: 'main' | 'alt' | 'compare' }[];
  scale: number;
  /** 長條共用從 0 起的尺度，相近的數值看不出差別，差多少直接寫出來。 */
  notes?: string[];
};

@Component({
  selector: 'app-rank-chart',
  imports: [DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './rank-chart.html',
  styleUrl: './rank-chart.css',
})
export class RankChart {
  readonly data = input.required<RankChartData>();
  readonly state = input<'default' | 'preview' | 'selected'>('default');
  readonly canDrillDown = input(false);
  readonly openStation = output<string>();
}
