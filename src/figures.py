"""Static figures for the final notebook (kept out of the notebook to keep cells short)."""
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch


def architecture_diagram(n_in=29, hidden=(128, 64), dropout=0.3, pos_weight=15.0, path=None):
    """Block diagram of the SiteMLP: input -> [Linear, BatchNorm, LeakyReLU, Dropout] x 2 -> Linear -> logit."""
    fig, ax = plt.subplots(figsize=(15, 5.2))
    ax.set_xlim(0, 15); ax.set_ylim(0, 5.2); ax.axis("off")
    colours = {"input": "#d9d9d9", "linear": "#9ecae1", "bn": "#c7e9c0", "act": "#fdd0a2",
               "drop": "#f2f2f2", "out": "#fcbba1", "loss": "#ffffff"}

    def box(x, w, h, text, kind, sub=None):
        y = 2.6 - h / 2
        ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.03", fc=colours[kind], ec="black", lw=1))
        ax.text(x + w / 2, 2.6, text, ha="center", va="center", fontsize=9, rotation=90 if h > 2.2 and w < 0.7 else 0)
        if sub:
            ax.text(x + w / 2, y - 0.25, sub, ha="center", va="top", fontsize=8, color="#444444")
        return x + w

    def arrow(x0, x1):
        ax.add_patch(FancyArrowPatch((x0 + 0.05, 2.6), (x1 - 0.05, 2.6), arrowstyle="-|>", mutation_scale=12, lw=1))

    height = lambda n: 0.8 + 3.2 * (n / max(hidden))          # block height ~ layer width
    x = 0.2
    end = box(x, 1.3, height(n_in) + 0.4, f"Input\n{n_in} features\n(log1p +\nstandardised)", "input",
              "fitted on 2016 only")
    params = 0; prev = n_in
    for i, h in enumerate(hidden, 1):
        arrow(end, end + 0.35); x = end + 0.35
        params_layer = prev * h + h + 2 * h
        end = box(x, 0.6, height(h), f"Linear {prev}→{h}", "linear", f"{prev * h + h:,} params")
        arrow(end, end + 0.15); end = box(end + 0.15, 0.6, height(h), f"BatchNorm1d({h})", "bn")
        arrow(end, end + 0.15); end = box(end + 0.15, 0.6, height(h), "LeakyReLU(0.01)", "act")
        arrow(end, end + 0.15); end = box(end + 0.15, 0.6, height(h), f"Dropout(p={dropout})", "drop")
        ax.text(x + 1.3, 2.6 + height(h) / 2 + 0.25, f"hidden layer {i}: {h} units", ha="center", fontsize=9,
                fontweight="bold")
        params += params_layer; prev = h
    arrow(end, end + 0.35)
    end = box(end + 0.35, 0.9, 1.0, f"Linear {prev}→1\n(logit)", "out", f"{prev + 1} params")
    params += prev + 1
    arrow(end, end + 0.35)
    end = box(end + 0.35, 2.6, 1.6, "BCEWithLogitsLoss\npos_weight = √(neg/pos)\n" + f"≈ {pos_weight:.0f}", "loss",
              "training: Adam lr 1e-3, batch 1024,\n≤ 50 epochs, early stop on PR-AUC (patience 5)")
    ax.text(end - 1.3, 2.6 + 1.2, "score = sigmoid(logit)\n→ percentile tier", ha="center", fontsize=9)
    ax.set_title(f"SiteMLP: {n_in} → {' → '.join(map(str, hidden))} → 1   ({params:,} trainable parameters, "
                 "Xavier-uniform initialisation)", fontsize=12)
    plt.tight_layout()
    if path is not None:
        fig.savefig(path, dpi=150)
    return fig
