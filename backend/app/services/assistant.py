"""Rule-based meal suggestions. Fixed rules, no AI model, not medical advice."""

MOODS = [
    {
        "keys": ["stress", "anxious", "anxiety", "exam", "tense"],
        "explanation": "When you are stressed, warm, easy-to-digest food and complex carbs help steady your mood and energy. Go easy on caffeine and deep-fried snacks.",
        "prefer": ["Pongal", "Curd Rice", "Fruit Salad", "Idli (2 pcs)"],
        "avoid": ["Filter Coffee", "Samosa (2 pcs)", "Chilli Chicken"],
    },
    {
        "keys": ["headache", "migraine"],
        "explanation": "Headaches are often linked to dehydration and skipped meals. Hydrating, light food with a little salt tends to help.",
        "prefer": ["Buttermilk", "Sambar Rice", "Garden Salad Bowl", "Idli (2 pcs)"],
        "avoid": ["Samosa (2 pcs)", "Chilli Chicken"],
    },
    {
        "keys": ["tired", "fatigue", "sleepy", "low energy", "weak"],
        "explanation": "For low energy, pair steady carbohydrates with protein so the energy lasts through your next class.",
        "prefer": ["Masala Dosa", "Dal Makhani", "Chicken Biryani", "Fruit Salad"],
        "avoid": ["Poori Bhaji (3 pcs)"],
    },
    {
        "keys": ["cold", "cough", "throat", "flu"],
        "explanation": "Warm, peppery and soupy dishes are soothing for a cold. Skip chilled drinks until you feel better.",
        "prefer": ["Pongal", "Sambar Rice", "Filter Coffee", "Veg Curry Bowl"],
        "avoid": ["Mango Lassi", "Buttermilk", "Curd Rice"],
    },
    {
        "keys": ["fever"],
        "explanation": "With a fever, keep meals light, soft and hydrating so your body can focus on recovering.",
        "prefer": ["Idli (2 pcs)", "Curd Rice", "Buttermilk", "Fruit Salad"],
        "avoid": ["Chilli Chicken", "Samosa (2 pcs)", "Poori Bhaji (3 pcs)"],
    },
    {
        "keys": ["stomach", "acidity", "gas", "bloat", "indigestion"],
        "explanation": "For an upset stomach, cooling probiotic foods and plain rice are gentle. Avoid oily and spicy dishes today.",
        "prefer": ["Curd Rice", "Buttermilk", "Idli (2 pcs)"],
        "avoid": ["Chilli Chicken", "Samosa (2 pcs)", "Paneer Butter Masala"],
    },
    {
        "keys": ["gym", "workout", "protein", "muscle"],
        "explanation": "After a workout, prioritise protein with some carbs to refuel and help your muscles recover.",
        "prefer": ["Chicken Biryani", "Chilli Chicken", "Paneer Butter Masala", "Dal Makhani"],
        "avoid": [],
    },
]

DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]


NOTE = "General food tips, not medical advice. If you feel unwell, please see a doctor."


def _describe(item: dict) -> str:
    n = item["nutrition"]
    return f"{n['protein']:g} g protein, {n['fiber']:g} g fibre"


def suggest(text: str, items: list[dict]) -> dict:
    """`items` are dishes that can be ordered now."""
    text = text.lower()
    rule = next((m for m in MOODS if any(k in text for k in m["keys"])), None)
    by_name = {i["name"]: i for i in items}
    if rule:
        picks = [by_name[n] for n in rule["prefer"] if n in by_name]
        tip, avoid = rule["explanation"], rule["avoid"]
    else:
        known = [i for i in items if i["nutrition"]]
        picks = sorted(known, key=lambda i: -i["nutrition"]["fiber"])[:3]
        tip = "No match, so here are some high-fibre picks. Try: stressed, tired, cold."
        avoid = []
    return present(picks, tip, avoid)


def present(picks: list[dict], tip: str, avoid: list[str] | None = None) -> dict:
    return {
        "items": [
            {
                "item_id": i["id"],
                "canteen_id": i["canteen_id"],
                "name": i["name"],
                "why": _describe(i) if i["nutrition"] else i["description"],
            }
            for i in picks
        ],
        "avoid": avoid or [],
        "tip": tip,
        "note": NOTE,
    }


MEALS = {
    "breakfast": {"Breakfast"},
    "lunch": {"Main Course", "Meals"},
    "snack": {"Healthy Options", "Snacks", "Starters"},
    "dinner": {"Main Course", "Meals", "Light Meals"},
}


def week_plan(items: list[dict], protein: int, carbs: int, calories: int) -> dict:
    """A sample week from dishes on the menu: highest protein first, changing daily."""
    known = [i for i in items if i["nutrition"]]
    known.sort(key=lambda i: (-i["nutrition"]["protein"], i["name"]))
    plan = {}
    for n, day in enumerate(DAYS):
        plan[day] = {}
        for meal, categories in MEALS.items():
            pool = [i for i in known if i["category"] in categories] or known
            if pool:
                item = pool[(n + (2 if meal == "dinner" else 0)) % len(pool)]
                plan[day][meal] = {
                    "item_id": item["id"],
                    "name": item["name"],
                    "about": _describe(item),
                }
    return {
        "targets": {"protein": protein, "carbs": carbs, "calories": calories},
        "plan": plan,
        "note": f"This sample does not add up to your targets exactly. {NOTE}",
    }
