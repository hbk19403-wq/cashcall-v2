import React from "react";
import { formatMillicentsToUsd, parseDollarsToMillicents } from "@cashcall/domain-money";
import { generateSeasonalForecast } from "@cashcall/domain-accounting";

export default function ForecastPage() {
  const history = [];
  const baseMs = Date.parse("2026-08-03T12:00:00Z");
  for (let d = 0; d < 56; d++) {
    const dt = new Date(baseMs + d * 86_400_000);
    const dow = dt.getUTCDay();
    const isWeekend = dow === 5 || dow === 6;
    history.push({
      businessDate: dt.toISOString().slice(0, 10),
      trueNetSalesMillicents: isWeekend ? parseDollarsToMillicents("12200.00") : parseDollarsToMillicents("6800.00"),
      foodCostBps: 2800,
      laborCostBps: 2950
    });
  }
  const days = generateSeasonalForecast({
    history,
    startDate: "2026-09-28",
    horizonDays: 7
  });

  return (
    <div>
      <h1>8-Week Same-Weekday Seasonal Forecast</h1>
      <section className="cc-card" style={{ overflowX: "auto" }}>
        <table className="cc-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Projected True Net Sales</th>
              <th>Projected Food</th>
              <th>Projected Burdened Labor</th>
              <th>Model</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.targetDate}>
                <td>{d.targetDate}</td>
                <td>{formatMillicentsToUsd(d.projectedNetSalesMillicents)}</td>
                <td>{formatMillicentsToUsd(d.projectedFoodMillicents)}</td>
                <td>{formatMillicentsToUsd(d.projectedLaborMillicents)}</td>
                <td>{d.modelVersion}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
