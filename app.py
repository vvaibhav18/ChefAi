import os
import json
import sqlite3
from functools import wraps
from flask import Flask, render_template, request, jsonify, session
from werkzeug.security import generate_password_hash, check_password_hash
from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

app = Flask(__name__)
app.secret_key = os.getenv("SECRET_KEY", "chefai_dev_secret_key")

DB_NAME = "database.db"
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()


# ---------------- DATABASE SETUP (SQLite) ----------------
def get_db():
    conn = sqlite3.connect(DB_NAME)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_db()
    cursor = conn.cursor()

    # Users table for Login / Sign Up
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)

    # Recipes table linked to each user
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS recipes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            title TEXT NOT NULL,
            description TEXT,
            cook_time TEXT,
            difficulty TEXT,
            calories TEXT,
            ingredients_json TEXT NOT NULL,
            steps_json TEXT NOT NULL,
            tip TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users (id)
        )
    """)

    conn.commit()
    conn.close()


# Decorator to protect private API routes
def login_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if "user_id" not in session:
            return jsonify({"error": "Please log in first."}), 401
        return f(*args, **kwargs)
    return decorated


# ---------------- PAGE ROUTE ----------------
@app.route("/")
def home():
    return render_template("index.html")


# ---------------- AUTHENTICATION API ----------------
@app.route("/api/me", methods=["GET"])
def get_current_user():
    if "user_id" not in session:
        return jsonify({"user": None})

    conn = get_db()
    user = conn.execute(
        "SELECT id, name, email FROM users WHERE id = ?",
        (session["user_id"],)
    ).fetchone()
    conn.close()

    if not user:
        session.clear()
        return jsonify({"user": None})

    return jsonify({"user": dict(user)})


@app.route("/api/signup", methods=["POST"])
def signup():
    data = request.get_json() or {}
    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    if not name or not email or len(password) < 4:
        return jsonify({"error": "Enter name, valid email, and password (min 4 chars)."}), 400

    password_hash = generate_password_hash(password)

    conn = get_db()
    try:
        cursor = conn.execute(
            "INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)",
            (name, email, password_hash)
        )
        conn.commit()
        user_id = cursor.lastrowid
    except sqlite3.IntegrityError:
        conn.close()
        return jsonify({"error": "An account with this email already exists."}), 409

    conn.close()
    session["user_id"] = user_id
    return jsonify({"user": {"id": user_id, "name": name, "email": email}}), 201


@app.route("/api/login", methods=["POST"])
def login():
    data = request.get_json() or {}
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    conn = get_db()
    user = conn.execute(
        "SELECT id, name, email, password_hash FROM users WHERE email = ?",
        (email,)
    ).fetchone()
    conn.close()

    if not user or not check_password_hash(user["password_hash"], password):
        return jsonify({"error": "Invalid email or password."}), 401

    session["user_id"] = user["id"]
    return jsonify({
        "user": {"id": user["id"], "name": user["name"], "email": user["email"]}
    })


@app.route("/api/guest", methods=["POST"])
def guest_login():
    guest_email = "guest@chefai.demo"
    conn = get_db()
    user = conn.execute(
        "SELECT id, name, email FROM users WHERE email = ?",
        (guest_email,)
    ).fetchone()

    if not user:
        cursor = conn.execute(
            "INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)",
            ("Guest Chef", guest_email, generate_password_hash("guest1234"))
        )
        conn.commit()
        user_id = cursor.lastrowid
        user_data = {"id": user_id, "name": "Guest Chef", "email": guest_email}
    else:
        user_data = dict(user)

    conn.close()
    session["user_id"] = user_data["id"]
    return jsonify({"user": user_data})


@app.route("/api/logout", methods=["POST"])
def logout():
    session.clear()
    return jsonify({"message": "Logged out successfully."})


# ---------------- GENERATIVE AI RECIPE API ----------------
def smart_offline_fallback(ingredients, diet, cook_time):
    main_items = ", ".join(ingredients[:3])
    return {
        "title": f"Quick {diet} {ingredients[0].title()} Skillet",
        "description": f"A flavorful homemade {diet.lower()} dish crafted around {main_items} ready in {cook_time}.",
        "cook_time": cook_time,
        "difficulty": "Easy",
        "calories": "340 kcal",
        "ingredients": [f"1 cup {item}" for item in ingredients] + [
            "1 tbsp cooking oil or butter",
            "Salt, pepper, and basic spices to taste"
        ],
        "steps": [
            f"Wash and chop {main_items} into even bite-sized pieces.",
            "Heat oil in a pan over medium flame and saute aromatics for 2 minutes.",
            f"Add {', '.join(ingredients)} along with salt and spices, stirring well.",
            f"Cover and cook on medium-low heat until tender (within {cook_time}).",
            "Taste, adjust seasoning, garnish, and serve hot."
        ],
        "tip": "Add a squeeze of fresh lemon juice right before serving to brighten all the flavors."
    }


@app.route("/api/generate-recipe", methods=["POST"])
@login_required
def generate_recipe():
    data = request.get_json() or {}
    ingredients = data.get("ingredients", [])
    diet = data.get("diet", "Vegetarian")
    cook_time = data.get("cook_time", "30 mins")

    if not ingredients:
        return jsonify({"error": "Please add at least one ingredient."}), 400

    # Use live Google Gemini API if key is set in .env
    if GEMINI_API_KEY and GEMINI_API_KEY != "PASTE_YOUR_FREE_GEMINI_API_KEY_HERE":
        prompt = f"""
        Create one realistic, delicious recipe using these ingredients: {', '.join(ingredients)}.
        Diet preference: {diet}.
        Maximum cooking time: {cook_time}.
        You may include basic pantry staples like oil, salt, water, and common spices.

        Return ONLY a valid JSON object with these exact keys:
        {{
            "title": "Recipe Name",
            "description": "One short appetizing sentence",
            "cook_time": "{cook_time}",
            "difficulty": "Easy or Medium",
            "calories": "e.g., 380 kcal",
            "ingredients": ["item 1 with quantity", "item 2 with quantity"],
            "steps": ["Step 1...", "Step 2...", "Step 3..."],
            "tip": "One short chef pro tip"
        }}
        """

        client = genai.Client(api_key=GEMINI_API_KEY)
        # Try free-tier Gemini models in order
        for model_name in ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-3-flash-preview"]:
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json"
                    )
                )
                raw_text = response.text.strip()
                if raw_text.startswith("```"):
                    raw_text = raw_text.strip("`").replace("json", "", 1).strip()

                recipe_data = json.loads(raw_text)
                return jsonify({
                    "recipe": recipe_data,
                    "source": f"Live Gemini AI ({model_name})"
                })
            except Exception as e:
                print(f"Model {model_name} failed: {e}")

    # Offline fallback ensures your live demo never crashes even without Wi-Fi
    fallback = smart_offline_fallback(ingredients, diet, cook_time)
    return jsonify({
        "recipe": fallback,
        "source": "Offline Smart Fallback (Add GEMINI_API_KEY in .env for Live AI)"
    })


# ---------------- COOKBOOK CRUD API (SQLite) ----------------
@app.route("/api/recipes", methods=["GET"])
@login_required
def get_saved_recipes():
    conn = get_db()
    rows = conn.execute(
        "SELECT * FROM recipes WHERE user_id = ? ORDER BY id DESC",
        (session["user_id"],)
    ).fetchall()
    conn.close()

    recipes = []
    for row in rows:
        recipes.append({
            "id": row["id"],
            "title": row["title"],
            "description": row["description"],
            "cook_time": row["cook_time"],
            "difficulty": row["difficulty"],
            "calories": row["calories"],
            "ingredients": json.loads(row["ingredients_json"]),
            "steps": json.loads(row["steps_json"]),
            "tip": row["tip"]
        })

    return jsonify({"recipes": recipes})


@app.route("/api/recipes", methods=["POST"])
@login_required
def save_recipe():
    data = request.get_json() or {}
    if not data.get("title"):
        return jsonify({"error": "Recipe title is required."}), 400

    conn = get_db()
    cursor = conn.execute(
        """
        INSERT INTO recipes (
            user_id, title, description, cook_time, difficulty,
            calories, ingredients_json, steps_json, tip
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            session["user_id"],
            data.get("title"),
            data.get("description", ""),
            data.get("cook_time", "30 mins"),
            data.get("difficulty", "Easy"),
            data.get("calories", "350 kcal"),
            json.dumps(data.get("ingredients", [])),
            json.dumps(data.get("steps", [])),
            data.get("tip", "")
        )
    )
    conn.commit()
    new_id = cursor.lastrowid
    conn.close()

    return jsonify({"id": new_id, "message": "Recipe saved to SQLite database!"}), 201


@app.route("/api/recipes/<int:recipe_id>", methods=["DELETE"])
@login_required
def delete_recipe(recipe_id):
    conn = get_db()
    cursor = conn.execute(
        "DELETE FROM recipes WHERE id = ? AND user_id = ?",
        (recipe_id, session["user_id"])
    )
    conn.commit()
    conn.close()

    if cursor.rowcount == 0:
        return jsonify({"error": "Recipe not found."}), 404

    return jsonify({"message": "Recipe deleted."})


if __name__ == "__main__":
    init_db()
    print("ChefAI is running at http://127.0.0.1:5000")
    app.run(debug=True, port=5000)
