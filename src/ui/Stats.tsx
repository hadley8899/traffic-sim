import {useStore} from "./store";

export function Stats() {
    const metrics = useStore((s) => s.metrics);
    if (!metrics) return null;

    const items = [
        {label: "Vehicles", value: metrics.count.toFixed(0), primary: true},
        {label: "Mean speed", value: `${(metrics.meanSpeed * 3.6).toFixed(0)} km/h`, primary: true},
        {label: "Flow", value: `${metrics.flow.toFixed(0)} /h`, primary: false},
        {label: "Queue", value: metrics.queue.toFixed(0), primary: true, warning: metrics.queue >= 8},
        {label: "Arrived", value: metrics.arrived.toFixed(0), primary: false},
        {
            label: "Travel",
            value: metrics.meanTravelTime > 0 ? `${metrics.meanTravelTime.toFixed(0)} s` : "—",
            primary: false,
        },
        {label: "Sim time", value: `${metrics.time.toFixed(0)} s`, primary: true},
    ];

    return (
        <div className="stats" aria-label="Live simulation metrics">
            {items.map((it) => (
                <div
                    className={`stat${it.primary ? "" : " stat--secondary"}${it.warning ? " stat--warning" : ""}`}
                    key={it.label}
                >
                    <span className="stat-value">{it.value}</span>
                    <span className="stat-label">{it.label}</span>
                </div>
            ))}
        </div>
    );
}
