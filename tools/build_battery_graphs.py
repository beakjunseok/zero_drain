"""배터리 저항 실험 CSV로 발표용 그래프 4장을 만든다. 실행: python tools/build_battery_graphs.py"""
import csv
from pathlib import Path
from statistics import mean

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parent.parent
EXPERIMENTS = ROOT / "experiments"
OUTPUT = ROOT / "docs" / "graphs"
INK, MUTED, GRID = "#191919", "#666666", "#e4e4e4"
BLUE, ORANGE, AQUA = "#257de0", "#f47230", "#00b894"
METER_STEP_VOLTS = 0.004  # INA219 전압 눈금 한 칸
# 저항이 미리 닿아 V1이 낮게 찍힌 것으로 추정한 값(experiments/battery_experiment_notes.md)
EXCLUDED_TRIALS = {("room", 3), ("room_same_seat", 3)}

plt.rcParams.update({"font.family": "Malgun Gothic", "axes.unicode_minus": False, "text.color": INK, "font.size": 15})


def read_resistances():
    """조건별 저항 목록을 돌려준다. 제외하기로 한 측정은 뺀다."""
    grouped = {}
    for name in ("battery_internal_resistance.csv", "battery_contact_check.csv", "battery_same_seat.csv"):
        with open(EXPERIMENTS / name, encoding="utf-8-sig", newline="") as file:
            for row in csv.DictReader(file):
                if (row["condition"], int(row["trial"])) not in EXCLUDED_TRIALS:
                    grouped.setdefault(row["condition"], []).append(float(row["r_ohm"]))
    grouped["room_same_seat"] = grouped.pop("contact_check") + grouped["room_same_seat"]
    return grouped


def new_figure(title, subtitle, footnote):
    figure, axes = plt.subplots(figsize=(13.33, 7.5), dpi=150, facecolor="white")
    figure.subplots_adjust(left=0.08, right=0.97, top=0.76, bottom=0.24)
    figure.text(0.03, 0.93, title, fontsize=25, fontweight="bold", va="center")
    figure.text(0.03, 0.865, subtitle, fontsize=15, color=MUTED, va="center")
    figure.text(0.03, 0.045, footnote, fontsize=11.5, color=MUTED, va="center", linespacing=1.5)
    for side in ("top", "right", "left"):
        axes.spines[side].set_visible(False)
    axes.spines["bottom"].set_color("#b5b5b5")
    axes.grid(axis="y", color=GRID, linewidth=1)
    axes.set_axisbelow(True)
    axes.tick_params(length=0, colors=MUTED)
    return figure, axes


def draw_group(axes, x, values, color, label_offset=None):
    """측정값을 점으로, 평균을 가로줄과 숫자로 그린다. label_offset이 없으면 숫자를 줄 오른쪽에 둔다."""
    spread = [(i - (len(values) - 1) / 2) * 0.09 for i in range(len(values))]
    axes.scatter([x + s for s in spread], values, s=110, color=color, edgecolors="white", linewidths=2, zorder=3)
    axes.plot([x - 0.3, x + 0.3], [mean(values)] * 2, color=INK, linewidth=2, zorder=2)
    style = {"fontsize": 17, "fontweight": "bold"}
    if label_offset is None:
        axes.text(x + 0.33, mean(values), f"{mean(values):.3f}Ω", ha="left", va="center", **style)
    else:
        axes.text(x, max(values) + label_offset, f"{mean(values):.3f}Ω", ha="center", va="bottom", **style)


def build_overview(data):
    figure, axes = new_figure(
        "온도보다 접촉이 저항을 더 크게 바꿨다",
        "18650 셀 + 홀더 접점 + 전선의 전체 저항(Ω)  ·  점: 한 번 잰 값, 가로줄: 평균",
        "①에서는 실내 측정 뒤 빠진 VIN+ 선을 다시 꽂아, 온도와 접촉의 영향이 섞였을 수 있다. 온도는 셀 겉에서 쟀다.\n"
        "저항이 미리 닿은 것으로 추정한 2개(0.185Ω, 0.110Ω)는 뺐다. ②와 ③의 실내는 온도가 비슷하고, 셀이 홀더에 닿은 상태가 다르다.")
    columns = [(0, "room", "실내\n23℃", BLUE), (1, "ice_pack", "아이스팩\n3℃", BLUE), (2, "freezer", "얼음+소금\n-3℃", BLUE),
               (3.5, "room_repeat", "실내\n22℃", ORANGE), (5, "room_same_seat", "실내\n23~25℃", AQUA), (6, "hot_pack_same_seat", "핫팩\n36~37℃", AQUA)]
    for x, condition, _, color in columns:
        draw_group(axes, x, data[condition], color, 0.022)
    axes.set_xticks([c[0] for c in columns], [c[2] for c in columns], fontsize=15, color=INK)
    axes.set_xlim(-0.6, 6.6)
    axes.set_ylim(0, 0.95)
    axes.set_yticks([0, 0.2, 0.4, 0.6, 0.8])
    for x, text in ((1, "① 처음 실험"), (3.5, "② 셀을 뺐다 다시 끼움"), (5.5, "③ 셀을 돌려 맞춘 뒤")):
        axes.text(x, 0.965, text, ha="center", va="bottom", fontsize=15.5, fontweight="bold")
    for x in (2.75, 4.25):
        axes.axvline(x, color="#c8c8c8", linewidth=1)
    return figure


def build_same_seat(data):
    room, hot = data["room_same_seat"], data["hot_pack_same_seat"]
    step = METER_STEP_VOLTS / 0.72
    figure, axes = new_figure(
        "따뜻할 때 조금 작았지만, 측정 한계와 비슷한 차이다",
        "셀을 같은 자리에 두고 잰 전체 저항(Ω)  ·  점: 한 번 잰 값, 가로줄: 평균  ·  세로축은 0부터 시작하지 않는다",
        "실내 평균과 핫팩 평균의 차이는 "
        f"{mean(room) - mean(hot):.3f}Ω({(1 - mean(hot) / mean(room)) * 100:.1f}%). 센서 눈금 한 칸 = 4mV ÷ 0.72A = 약 {step:.4f}Ω.\n"
        "핫팩은 온도가 변하는 중에 쟀다(안정 확인 안 됨). 실내에서 저항이 미리 닿은 것으로 추정한 1개(0.110Ω)는 뺐다.")
    axes.axhspan(mean(room) - step, mean(room), color="#ececec", zorder=0)
    axes.text(2.0, mean(room) - step / 2, "회색 띠:\n센서 눈금 한 칸", ha="center", va="center", fontsize=14, color=MUTED)
    draw_group(axes, 0, room, BLUE)
    draw_group(axes, 1.1, hot, ORANGE)
    axes.set_xticks([0, 1.1], ["실내 23~25℃ (4번)", "핫팩 36~37℃ (5번)"], fontsize=17, color=INK)
    axes.set_xlim(-0.6, 2.45)
    axes.set_ylim(0.282, 0.302)
    axes.set_yticks([0.285, 0.290, 0.295, 0.300])
    return figure


def build_combined(data):
    """실내 두 묶음을 한 칸에 모아 두 평균의 평균을 그린다. 접촉 상태가 다른 값을 합친 것임을 그림에 밝힌다."""
    first, later = data["room"], data["room_same_seat"]
    room_mean = (mean(first) + mean(later)) / 2
    figure, axes = new_figure(
        "추울 때 크고 따뜻할 때 작았다 (접촉 영향이 섞인 값)",
        "18650 셀 + 홀더 접점 + 전선의 전체 저항(Ω)  ·  점: 한 번 잰 값, 가로줄: 평균",
        f"실내는 처음(파랑, 평균 {mean(first):.3f}Ω)과 셀을 다시 맞춘 뒤(초록, 평균 {mean(later):.3f}Ω)의 평균이다. 두 묶음은 접촉 상태가 다르다.\n"
        f"셀을 다시 끼운 직후 접촉이 나빴던 실내 5개(평균 {mean(data['room_repeat']):.2f}Ω)와 저항이 미리 닿은 것으로 추정한 2개는 뺐다. 온도의 영향으로 확정할 수 없다.")
    draw_group(axes, 0, data["freezer"], BLUE, 0.013)
    draw_group(axes, 1, data["ice_pack"], BLUE, 0.013)
    draw_group(axes, 3, data["hot_pack_same_seat"], AQUA, 0.013)
    for values, color in ((first, BLUE), (later, AQUA)):
        axes.scatter([2 + (i - (len(values) - 1) / 2) * 0.09 for i in range(len(values))], values, s=110, color=color, edgecolors="white", linewidths=2, zorder=3)
    axes.plot([1.7, 2.3], [room_mean] * 2, color=INK, linewidth=2)
    axes.text(2.33, room_mean, f"{room_mean:.3f}Ω", ha="left", va="center", fontsize=17, fontweight="bold")
    for color, label in ((BLUE, "처음 실험"), (AQUA, "셀을 다시 맞춘 뒤")):
        axes.scatter([], [], s=110, color=color, label=label)
    axes.legend(loc="upper right", frameon=False, fontsize=14)
    axes.set_xticks(range(4), ["얼음+소금\n-3℃", "아이스팩\n3℃", "실내\n23~25℃", "핫팩\n36~37℃"], fontsize=15, color=INK)
    axes.set_xlim(-0.6, 3.6)
    axes.set_ylim(0, 0.55)
    axes.set_yticks([0, 0.1, 0.2, 0.3, 0.4])
    return figure


def build_relative(data):
    """각 조건을 같은 때 잰 실내 평균으로 나눠 %로 그린다. 처음 실험과 셀을 다시 맞춘 뒤는 기준이 서로 다르다."""
    first, later = mean(data["room"]), mean(data["room_same_seat"])
    figure, axes = new_figure(
        "추울 때 저항이 커지고, 따뜻할 때는 거의 같았다",
        "같은 때 잰 실내 평균을 100%로 놓은 전체 저항(셀 + 홀더 접점 + 전선)  ·  점: 한 번 잰 값, 가로줄: 평균",
        f"실내 100%는 얼음+소금·아이스팩에서 {first:.3f}Ω, 핫팩에서 {later:.3f}Ω이다(핫팩 전에 셀을 다시 끼움). 핫팩의 차이는 센서 눈금 한 칸(약 {METER_STEP_VOLTS / 0.72 / later * 100:.0f}%)과 비슷하다.\n"
        "얼음+소금·아이스팩은 실내 측정 뒤 빠진 선을 다시 꽂아 접촉의 영향이 섞였을 수 있다. 접촉이 나빴던 실내 5개(0.79Ω)와 저항이 미리 닿은 것으로 추정한 2개는 뺐다.")
    axes.axhline(100, color="#8a8a8a", linewidth=1.5, linestyle=(0, (5, 4)), zorder=1)
    columns = [(0, "freezer", first, BLUE), (1, "ice_pack", first, BLUE), (3, "hot_pack_same_seat", later, BLUE)]
    for x, condition, baseline, color in columns:
        values = [value / baseline * 100 for value in data[condition]]
        axes.scatter([x + (i - (len(values) - 1) / 2) * 0.09 for i in range(len(values))], values, s=110, color=color, edgecolors="white", linewidths=2, zorder=3)
        axes.plot([x - 0.3, x + 0.3], [mean(values)] * 2, color=INK, linewidth=2, zorder=2)
        axes.text(x, max(values) + 4, f"{mean(values):.0f}%", ha="center", va="bottom", fontsize=20, fontweight="bold")
    room = [value / first * 100 for value in data["room"]] + [value / later * 100 for value in data["room_same_seat"]]
    axes.scatter([2 + (i - (len(room) - 1) / 2) * 0.075 for i in range(len(room))], room, s=110, color=BLUE, edgecolors="white", linewidths=2, zorder=3)
    axes.text(2, 105.5, "100% (기준)", ha="center", va="bottom", fontsize=20, fontweight="bold")
    axes.set_xticks(range(4), ["얼음+소금\n-3℃", "아이스팩\n3℃", "실내\n23~25℃", "핫팩\n36~37℃"], fontsize=15, color=INK)
    axes.set_xlim(-0.6, 3.6)
    axes.set_ylim(0, 150)
    axes.set_yticks([0, 25, 50, 75, 100], ["0%", "25%", "50%", "75%", "100%"])
    return figure


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    resistances = read_resistances()
    for file_name, build in (("battery_1_overview.png", build_overview), ("battery_2_same_seat.png", build_same_seat),
                             ("battery_3_combined.png", build_combined), ("battery_4_relative.png", build_relative)):
        build(resistances).savefig(OUTPUT / file_name)
        print(OUTPUT / file_name)
    print({name: (len(values), round(mean(values), 4)) for name, values in resistances.items()})
