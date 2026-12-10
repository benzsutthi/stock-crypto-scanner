"""Daily confirmed-bar indicators shared by the snapshot and watchlist alerts."""
def ema(values, period):
    out = [None] * len(values)
    if len(values) < period:
        return out
    value = sum(values[:period]) / period
    out[period - 1] = value
    for i in range(period, len(values)):
        value += (values[i] - value) * 2 / (period + 1)
        out[i] = value
    return out


def analyze(frame, volume_basis='base'):
    if len(frame) < 50:
        raise ValueError('At least 50 confirmed daily bars are required')
    closes = frame.Close.tolist()
    gain = sum(max(closes[i] - closes[i-1], 0) for i in range(1, 15)) / 14
    loss = sum(max(closes[i-1] - closes[i], 0) for i in range(1, 15)) / 14
    for i in range(15, len(closes)):
        gain = (gain * 13 + max(closes[i] - closes[i-1], 0)) / 14
        loss = (loss * 13 + max(closes[i-1] - closes[i], 0)) / 14
    rsi = 50 if gain == loss == 0 else 100 if loss == 0 else 100 - 100 / (1 + gain / loss)
    ema20, ema50 = ema(closes, 20), ema(closes, 50)
    e20, e50 = ema20[-1], ema50[-1]
    fast, slow = ema(closes, 12), ema(closes, 26)
    macd = [a-b for a, b in zip(fast, slow) if a is not None and b is not None]
    signal = ema(macd, 9)
    high = float(frame.High.iloc[-21:-1].max())
    avg = float(frame.Volume.iloc[-21:-1].mean())
    ratio = float(frame.Volume.iloc[-1]) / avg if avg > 0 else 0
    close_location = (closes[-1]-float(frame.Low.iloc[-1]))/(float(frame.High.iloc[-1])-float(frame.Low.iloc[-1])) if 'Low' in frame and frame.High.iloc[-1]>frame.Low.iloc[-1] else None
    if close_location is not None and not 0<=close_location<=1:
        close_location = None
    if 'QuoteVolume' in frame:
        turnover = float(frame.QuoteVolume.iloc[-20:].mean())
        liquidity_basis = 'quoted turnover from exchange'
    elif volume_basis == 'quote':
        turnover = float(frame.Volume.iloc[-20:].mean())
        liquidity_basis = 'Yahoo crypto reported USD volume'
    else:
        turnover = float((frame.Close*frame.Volume).iloc[-20:].mean())
        liquidity_basis = 'estimated adjusted close × base/share volume'
    strong_close = close_location is not None and close_location>=0.75 and ratio>=1.5
    labels = []
    score = 0
    def add(kind, label, points):
        nonlocal score
        labels.append(dict(type=kind, label=label, description=label))
        score += points
    if closes[-1] > high:
        add('breakout', '20D Breakout', 35)
    if rsi >= 70:
        add('rsi-high', 'RSI สูง · ร้อนแรง', 0)
    elif rsi >= 55:
        add('rsi-momentum', 'RSI โมเมนตัม', 15)
    elif rsi < 30:
        add('rsi-low', 'RSI Oversold', 10)
    if ratio >= 1.5:
        add('volume', f'Volume {ratio:.1f}×', 20)
    if len(signal) >= 2 and signal[-2] is not None and macd[-2] <= signal[-2] and macd[-1] > signal[-1]:
        add('macd', 'MACD Golden Cross', 20)
    if e50 and closes[-1] > e20 > e50:
        add('trend', 'ขาขึ้น EMA20/50', 10)
    if strong_close:
        add('strong-close', f'ปิดแข็งแรง {close_location*100:.0f}%', 10)
    # Early-cycle setup: tight base, a recent turn, confirmation and no chasing.
    # All windows exclude future bars; the base excludes the current bar.
    low = float(frame.Low.iloc[-21:-1].min()) if 'Low' in frame else None
    base_width = (high / low - 1) * 100 if low and low > 0 else None
    extension = (closes[-1] / e20 - 1) * 100
    distance = (closes[-1] / high - 1) * 100
    recent_ema_cross = any(closes[i-1] <= ema20[i-1] and closes[i] > ema20[i]
                           for i in range(len(closes)-5, len(closes)))
    recent_macd_cross = any(signal[i-1] is not None and macd[i-1] <= signal[i-1]
                            and macd[i] > signal[i] for i in range(len(macd)-3, len(macd)))
    new_breakout = closes[-1] > high and closes[-2] <= float(frame.High.iloc[-22:-2].max())
    histogram_rising = signal[-2] is not None and macd[-1]-signal[-1] > macd[-2]-signal[-2]
    conditions = {
        'tightBase': base_width is not None and base_width <= 15,
        'recentTurn': recent_ema_cross or recent_macd_cross or new_breakout,
        'trendImproving': closes[-1] > e20 and e20 > ema20[-4] and histogram_rising,
        'healthyRsi': 45 <= rsi <= 65,
        'volumeConfirmation': ratio >= 1.2,
        'notExtended': 0 <= extension <= 5 and -5 <= distance <= 3,
    }
    early_score = sum(conditions.values()) * 100 // len(conditions)
    early_cycle = all(conditions.values())
    if early_cycle:
        add('early-cycle', 'ต้นรอบ · ฐานแน่นและเริ่มกลับตัว', 0)
    atr14 = atr_pct = suggested_stop = None
    if 'Low' in frame and 'High' in frame:
        highs = frame.High.tolist()
        lows = frame.Low.tolist()
        trs = [
            max(highs[i] - lows[i], abs(highs[i] - closes[i - 1]), abs(lows[i] - closes[i - 1]))
            for i in range(1, len(closes))
        ]
        if len(trs) >= 14:
            atr = sum(trs[:14]) / 14
            for tr in trs[14:]:
                atr = (atr * 13 + tr) / 14
            decimals = 6 if closes[-1] < 1 else 2
            atr14 = round(float(atr), decimals)
            atr_pct = round(float(atr / closes[-1] * 100), 2) if closes[-1] > 0 else None
            stop_val = closes[-1] - 2 * atr
            suggested_stop = round(float(stop_val), decimals) if stop_val > 0 else None
    high52w = float(frame.High.max()) if 'High' in frame and not frame.High.empty else None
    low52w = float(frame.Low.min()) if 'Low' in frame and not frame.Low.empty else float(min(closes))
    high52w_dist = round((closes[-1] / high52w - 1) * 100, 2) if high52w and high52w > 0 else None
    range52w_pos = (
        round(max(0.0, min(1.0, (closes[-1] - low52w) / (high52w - low52w))), 3)
        if high52w and low52w is not None and high52w > low52w else None
    )

    ema200_series = ema(closes, 200)
    e200 = ema200_series[-1] if ema200_series else None
    ema200_dist = round((closes[-1] / e200 - 1) * 100, 2) if e200 and e200 > 0 else None
    mayer_multiple = round(closes[-1] / e200, 3) if e200 and e200 > 0 else None

    weekly_rsi = None
    try:
        if hasattr(frame.index, 'tz') or str(getattr(frame.index, 'dtype', '')).startswith('datetime64'):
            weekly_closes = frame.Close.resample('W-FRI').last().dropna().tolist()
            if len(weekly_closes) >= 15:
                wg = sum(max(weekly_closes[i] - weekly_closes[i - 1], 0) for i in range(1, 15)) / 14
                wl = sum(max(weekly_closes[i - 1] - weekly_closes[i], 0) for i in range(1, 15)) / 14
                for i in range(15, len(weekly_closes)):
                    wg = (wg * 13 + max(weekly_closes[i] - weekly_closes[i - 1], 0)) / 14
                    wl = (wl * 13 + max(weekly_closes[i - 1] - weekly_closes[i], 0)) / 14
                weekly_rsi = round(50 if wg == wl == 0 else 100 if wl == 0 else 100 - 100 / (1 + wg / wl), 1)
    except Exception:
        weekly_rsi = None

    # Long-term Accumulation Zone score (0-82 technical base; quality guardrails add up to +18 / -30).
    # Smooth continuous scoring prevents saturation at 100 and penalizes falling knives.
    dca_score = 42.0
    if mayer_multiple is not None:
        if mayer_multiple < 0.70:
            dca_score += 17.0
        elif mayer_multiple <= 0.85:
            dca_score += 17.0 + (mayer_multiple - 0.70) / 0.15 * 3.0  # peaks at +20 around 0.80-0.85
        elif mayer_multiple <= 1.05:
            dca_score += 20.0 - (mayer_multiple - 0.85) / 0.20 * 12.0  # +20 down to +8
        elif mayer_multiple <= 1.25:
            dca_score += 8.0 - (mayer_multiple - 1.05) / 0.20 * 16.0   # +8 down to -8
        elif mayer_multiple <= 1.80:
            dca_score += -8.0 - (mayer_multiple - 1.25) / 0.55 * 16.0  # -8 down to -24
        else:
            dca_score -= 24.0

    if high52w_dist is not None:
        if high52w_dist > -5:
            dca_score += -8.0 + (max(-5.0, high52w_dist) / -5.0) * 11.0  # -8 at ATH to +3 at -5%
        elif high52w_dist >= -25:
            dca_score += 3.0 + ((-high52w_dist - 5.0) / 20.0) * 9.0      # +3 to +12
        elif high52w_dist >= -50:
            dca_score += 12.0 - ((-high52w_dist - 25.0) / 25.0) * 2.0    # +12 to +10
        else:
            dca_score += max(5.0, 10.0 - ((-high52w_dist - 50.0) / 30.0) * 5.0)  # taper extreme crashes

    ref_rsi = weekly_rsi if weekly_rsi is not None else rsi
    if ref_rsi < 28:
        dca_score += 7.0
    elif ref_rsi <= 42:
        dca_score += 10.0 - abs(ref_rsi - 35.0) / 7.0 * 2.0  # peaks at +10 around RSI 35
    elif ref_rsi <= 55:
        dca_score += 8.0 - (ref_rsi - 42.0) / 13.0 * 6.0     # +8 down to +2
    elif ref_rsi <= 75:
        dca_score += 2.0 - (ref_rsi - 55.0) / 20.0 * 16.0    # +2 down to -14
    else:
        dca_score -= 14.0

    # Trend health & anti-falling-knife adjustments
    if e50 and e200 and e50 > e200 and mayer_multiple is not None and mayer_multiple <= 1.08:
        dca_score += 6.0  # Golden pullback: secular uptrend dipping near EMA200
    if mayer_multiple is not None and mayer_multiple <= 1.02 and (closes[-1] >= e20 or histogram_rising):
        dca_score += 4.0  # Stabilizing / reclaiming short-term momentum
    if e20 and e50 and e200 and closes[-1] < e20 < e50 < e200 and rsi < 35:
        dca_score -= 8.0  # Falling knife penalty: wait for base formation
    if atr_pct is not None and atr_pct > 7.5:
        dca_score -= 4.0  # Excessive daily volatility penalty

    dca_score = max(0, min(82, int(round(dca_score))))
    if dca_score >= 75:
        acc_zone, acc_label = 'deep-value', 'สะสมเข้มข้น · Deep Value'
    elif dca_score >= 58:
        acc_zone, acc_label = 'accumulate', 'ทยอยสะสม · Accumulate'
    elif dca_score >= 38:
        acc_zone, acc_label = 'fair', 'DCA ปกติ · Fair'
    else:
        acc_zone, acc_label = 'overheated', 'ชะลอ/ร้อนแรง · Overheated'

    return dict(price=float(closes[-1]), change=round((closes[-1]/closes[-2]-1)*100, 2),
                rsi=round(rsi, 1), weeklyRsi=weekly_rsi, volumeRatio=round(ratio, 2),
                ema20=e20, ema50=e50, ema200=e200, ema200Distance=ema200_dist,
                mayerMultiple=mayer_multiple,
                high20=high, breakoutDistance=round((closes[-1]/high-1)*100, 2),
                signals=labels, score=score, earlyCycle=early_cycle, earlyScore=early_score,
                earlyConditions=conditions, baseWidth=round(base_width, 2) if base_width is not None else None,
                ema20Distance=round(extension, 2), closeLocation=close_location,
                strongClose=strong_close, avgTurnover20=turnover, liquidityBasis=liquidity_basis,
                atr14=atr14, atrPct=atr_pct, suggestedStop=suggested_stop,
                high52w=high52w, low52w=low52w, high52wDistance=high52w_dist, range52wPos=range52w_pos,
                accumulationScore=dca_score, accumulationZone=acc_zone, accumulationLabel=acc_label)
