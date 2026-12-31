import { useEffect, useRef } from 'react';
import * as d3 from 'd3';

export default function CarbonGauge({ carbonData }) {
  const svgRef = useRef(null);

  useEffect(() => {
    if (!svgRef.current) return;

    // Consumption only. Never substitute production CO₂ for this indicator.
    const isAllowed = carbonData?.sourceStatus === 'fresh';
    const rawCo2 = carbonData?.intensite_emissions_conso;
    const co2 = isAllowed && typeof rawCo2 === 'number' && Number.isFinite(rawCo2) && rawCo2 >= 0 ? rawCo2 : null;
    const width = 250;
    const height = 150;
    const margin = 10;
    const radius = Math.min(width, height * 2) / 2 - margin;

    const svg = d3.select(svgRef.current);
    svg.selectAll("*").remove();

    const g = svg
      .attr("width", width)
      .attr("height", height)
      .append("g")
      .attr("transform", `translate(${width / 2},${height - 20})`);

    // Background arc (max ~150g for France, gauge up to 150)
    const MAX_CO2 = 150;
    const pct = co2 === null ? 0 : Math.max(0, Math.min(co2 / MAX_CO2, 1));

    const arcBg = d3.arc()
      .innerRadius(radius * 0.7)
      .outerRadius(radius)
      .startAngle(-Math.PI / 2)
      .endAngle(Math.PI / 2);

    g.append("path")
      .attr("d", arcBg)
      .attr("fill", "rgba(255,255,255,0.1)");

    const arcFg = d3.arc()
      .innerRadius(radius * 0.7)
      .outerRadius(radius)
      .startAngle(-Math.PI / 2)
      .endAngle(-Math.PI / 2 + pct * Math.PI);

    let color = co2 === null ? '#64748b' : '#10b981'; // green
    if (co2 > 50) color = '#f59e0b'; // orange
    if (co2 > 100) color = '#ef4444'; // red

    g.append("path")
      .attr("d", arcFg)
      .attr("fill", color)
      .style("transition", "d 1s ease-out");

    // Text
    g.append("text")
      .attr("text-anchor", "middle")
      .attr("y", -10)
      .style("fill", "white")
      .style("font-size", "28px")
      .style("font-weight", "bold")
      .text(co2 === null ? '—' : `${co2}`);
      
    g.append("text")
      .attr("text-anchor", "middle")
      .attr("y", 10)
      .style("fill", "#9ca3af")
      .style("font-size", "12px")
      .text("gCO₂eq/kWh");

  }, [carbonData]);

  const isStale = carbonData?.sourceStatus === 'stale';

  return (
    <div style={{ position: 'relative' }}>
      <h3 style={{ textAlign: 'center', marginBottom: '5px', color: '#f9fafb' }}>Intensité carbone de la consommation (RTE)</h3>
      <svg ref={svgRef}></svg>
      {isStale && <p role="status" style={{ textAlign: 'center', fontSize: 11, color: '#9ca3af', margin: '4px 0 0' }}>Donnée ancienne indisponible en direct</p>}
    </div>
  );
}
