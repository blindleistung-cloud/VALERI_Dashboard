// Unveränderte Kopie des Barwert-Kerns aus script.js (Stand vor #3, Commit f402bab).
// Dient ausschließlich als Referenz für den Regressionstest: Ergebnisse bei T <= 20 dürfen sich nicht ändern.

function performCalculations(data) {
    const results = {
        inputs: data,
        cases: {},
        chartData: {
            labels: [],
            datasets: { likely: [], worst: [], best: [] }
        }
    };

    const scenarios = ['likely', 'worst', 'best'];
    let maxLife = 0;

    scenarios.forEach(scen => {
        const sData = data.scenarios[scen];
        const life = sData.life;
        if (life > maxLife) maxLife = life;

        // WACC string is "6.50%", we need 0.065 for math
        // sData.wacc_disp is "6.50%"
        let waccVal = parseFloat(sData.wacc_disp) / 100;

        const stream = calculateNPVStream(
            sData.invest,
            sData.subsidy,
            sData.ops_cost,
            sData.other_rev,
            sData.savings,
            data.basePrice,
            sData.p_inc / 100,
            sData.s_inc / 100,
            waccVal,
            life
        );

        results.cases[scen] = {
            npv: stream.finalNPV,
            payback: stream.payback,
            life: life,
            savings: sData.savings,
            p_inc: sData.p_inc,
            cashFlows: stream.cashFlows
        };

        // Use chartPoints which now contains Annual Savings Volume
        results.chartData.datasets[scen] = stream.chartPoints;
    });

    for (let i = 1; i <= 15; i++) results.chartData.labels.push('Jahr ' + i);

    return results;
}

function calculateNPVStream(I0, Subsidy, OpsCost, OtherRev, E_save, P0, i_p, i_s, discount, T) {
    let npv = -I0 + Subsidy;
    let cumulative = -I0 + Subsidy;
    let cumDiscounted = -I0 + Subsidy;

    let paybackPeriod = null;
    let prevCumDiscounted = cumDiscounted;

    // For the chart, we now track "Annual Savings Volume in Euro"
    // This is simply: Annual Savings (kWh) * Energy Price (€/kWh)
    const chartPoints = [];
    // Note: Volume is an annual flow, so it starts at t=1 (or we can put 0 for t=0, but chart usually shows years 1-20 for flow)

    const cashFlows = [];
    cashFlows.push({ year: 0, flow: cumulative, disc: cumDiscounted, cum: cumDiscounted });

    if (cumDiscounted >= 0) paybackPeriod = 0;

    const maxCalc = 20;

    for (let t = 1; t <= maxCalc; t++) {
        let flow = 0;
        let discFlow = 0;
        let savingsVolume = 0;

        if (t <= T) {
            const price = P0 * Math.pow(1 + i_p, t);
            savingsVolume = E_save * price; // Volume: Savings €

            const costs = OpsCost * Math.pow(1 + i_s, t);
            const revs = OtherRev * Math.pow(1 + i_s, t);

            flow = savingsVolume - costs + revs;
            discFlow = flow / Math.pow(1 + discount, t);
        }

        npv += discFlow;
        cumulative += flow;
        cumDiscounted += discFlow;

        // Push Annual Savings Volume for the chart
        // If project ends, volume is null to break the line
        if (t <= T) {
            chartPoints.push(savingsVolume);
        } else {
            chartPoints.push(null);
        }

        if (t <= T) {
            cashFlows.push({
                year: t,
                flow: flow,
                disc: discFlow,
                cum: cumDiscounted
            });

            if (paybackPeriod === null && cumDiscounted >= 0) {
                // Dynamic Payback Calculation: using discounted values
                const fraction = Math.abs(prevCumDiscounted) / discFlow;
                paybackPeriod = (t - 1) + fraction;
            }
            prevCumDiscounted = cumDiscounted;
        }
    }

    return {
        finalNPV: npv,
        payback: paybackPeriod,
        chartPoints: chartPoints,
        cashFlows: cashFlows
    };
}

module.exports = { performCalculations, calculateNPVStream };
