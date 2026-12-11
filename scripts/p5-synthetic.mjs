// Synthetic fixture only; never use as real forecast evidence.
export function syntheticForecast(storeId, today, channel = "dine_in") {
    const date = (offset) => new Date(Date.parse(today + "T00:00:00Z") + offset * 86400000)
        .toISOString()
        .slice(0, 10);
    const target = date(1), ref = date(-1), asof = today + "T00:00:00+08:00", metric = channel === "dine_in" ? "dine_in_guests" : "completed_orders", platform = channel === "dine_in" ? "onsite" : "synthetic-delivery";
    const dimensions = {
        scope_id: storeId,
        channel,
        metric,
        platform,
        time_basis: channel === "dine_in" ? "arrival_time" : "completion_time",
        slot_id: "day",
        regime_id: "synthetic-v1",
    };
    return {
        schema_version: "3.0",
        authorized: true,
        request: {
            ...dimensions,
            conversation_date: today,
            timezone: "Asia/Shanghai",
            forecast_start_date: target,
            forecast_end_date: target,
            primary_target_date: target,
            reference_end_date: ref,
            data_complete_through: ref,
            data_as_of: asof,
            primary_reference_days: 14,
            candidate_lookback_days: 56,
            platform_members: [platform],
            counting_rule: "SYNTHETIC: dine-in actual guests / delivery completed orders independently",
            reference_data_source: "SYNTHETIC-NOT-REAL",
            include_same_weekday_comparison: false,
            slot: {
                slot_id: "day",
                label: "全天",
                start_minute: 0,
                end_minute: 1440,
            },
        },
        scope: {
            scope_type: "store",
            scope_id: storeId,
            scope_name: "P5 synthetic",
            store_ids: [storeId],
            aggregation_method: "single_store",
            lifecycle: "established",
        },
        history: Array.from({ length: 56 }, (_, i) => ({
            ...dimensions,
            business_date: date(i - 56),
            actual_value: 100,
            data_complete: true,
            count_reliable: true,
            business_status: "open",
            capacity_constrained: false,
            event_free: true,
            observed_at: date(i - 55) + "T00:00:00+08:00",
            data_source: "SYNTHETIC",
            source_record_id: "day-" + i,
        })),
        target_status: {
            [target]: { status: "open", source: "SYNTHETIC", known_at: asof },
        },
        calendar_overrides: {},
        event_source_checks: [
            "marketing_product",
            "operations_capacity",
            "brand_competition",
            "district_access",
            "channel_weather_regulatory",
        ].map((event_type) => ({
            event_type,
            connection_status: "connected",
            check_status: "checked",
            scope_ids: [storeId],
            channel,
            platform,
            slot_id: "day",
            query_start_at: date(-56) + "T00:00:00+08:00",
            query_end_at: date(2) + "T00:00:00+08:00",
            checked_at: asof,
            source: "SYNTHETIC",
            records_found: 0,
        })),
        operating_events: [],
        target_adjustments: [],
        backtest_residuals: [],
    };
}
