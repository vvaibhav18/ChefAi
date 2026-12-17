const QUICK_ITEMS = [
    "Paneer", "Tomato", "Onion", "Rice", "Eggs",
    "Potato", "Bread", "Cheese", "Spinach", "Chicken"
];

let authMode = "login";
let selectedIngredients = [];
let currentRecipe = null;
let savedRecipes = [];

// DOM Elements
const authScreen = document.getElementById("auth-screen");
const appScreen = document.getElementById("app-screen");
const tabLogin = document.getElementById("tab-login");
const tabSignup = document.getElementById("tab-signup");
const nameGroup = document.getElementById("name-group");
const authForm = document.getElementById("auth-form");
const authSubmitBtn = document.getElementById("auth-submit-btn");
const authError = document.getElementById("auth-error");
const guestBtn = document.getElementById("guest-btn");

const navUserName = document.getElementById("nav-user-name");
const navChefBtn = document.getElementById("nav-chef-btn");
const navCookbookBtn = document.getElementById("nav-cookbook-btn");
const cookbookCount = document.getElementById("cookbook-count");
const logoutBtn = document.getElementById("logout-btn");

const chefSection = document.getElementById("chef-section");
const cookbookSection = document.getElementById("cookbook-section");
const quickChips = document.getElementById("quick-chips");
const ingredientInput = document.getElementById("ingredient-input");
const addIngredientBtn = document.getElementById("add-ingredient-btn");
const selectedBox = document.getElementById("selected-ingredients");
const generateBtn = document.getElementById("generate-btn");
const generatorError = document.getElementById("generator-error");

const recipeResult = document.getElementById("recipe-result");
const saveRecipeBtn = document.getElementById("save-recipe-btn");
const cookbookGrid = document.getElementById("cookbook-grid");
const cookbookEmpty = document.getElementById("cookbook-empty");
const recipeModal = document.getElementById("recipe-modal");
const modalBody = document.getElementById("modal-body");
const modalClose = document.getElementById("modal-close");

function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text || "";
    return div.innerHTML;
}

// ---------------- AUTH LOGIC ----------------
tabLogin.addEventListener("click", () => {
    authMode = "login";
    tabLogin.classList.add("active");
    tabSignup.classList.remove("active");
    nameGroup.classList.add("hidden");
    authSubmitBtn.textContent = "Sign In";
    authError.classList.add("hidden");
});

tabSignup.addEventListener("click", () => {
    authMode = "signup";
    tabSignup.classList.add("active");
    tabLogin.classList.remove("active");
    nameGroup.classList.remove("hidden");
    authSubmitBtn.textContent = "Create Account";
    authError.classList.add("hidden");
});

authForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    authError.classList.add("hidden");

    const name = document.getElementById("auth-name").value.trim();
    const email = document.getElementById("auth-email").value.trim();
    const password = document.getElementById("auth-password").value;

    const endpoint = authMode === "signup" ? "/api/signup" : "/api/login";
    const payload = authMode === "signup" ? { name, email, password } : { email, password };

    try {
        const res = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });
        const data = await res.json();

        if (!res.ok) {
            authError.textContent = data.error || "Authentication failed.";
            authError.classList.remove("hidden");
            return;
        }
        enterApp(data.user);
    } catch {
        authError.textContent = "Cannot connect to Flask backend. Is app.py running?";
        authError.classList.remove("hidden");
    }
});

guestBtn.addEventListener("click", async () => {
    authError.classList.add("hidden");
    try {
        const res = await fetch("/api/guest", { method: "POST" });
        const data = await res.json();
        if (res.ok) enterApp(data.user);
    } catch {
        authError.textContent = "Cannot connect to Flask backend. Is app.py running?";
        authError.classList.remove("hidden");
    }
});

logoutBtn.addEventListener("click", async () => {
    await fetch("/api/logout", { method: "POST" });
    appScreen.classList.add("hidden");
    authScreen.classList.remove("hidden");
    authForm.reset();
});

async function checkSession() {
    const res = await fetch("/api/me");
    const data = await res.json();
    if (data.user) {
        enterApp(data.user);
    }
}

function enterApp(user) {
    navUserName.textContent = `Hi, ${user.name}`;
    authScreen.classList.add("hidden");
    appScreen.classList.remove("hidden");
    renderChips();
    loadCookbook();
}

// ---------------- NAVIGATION ----------------
navChefBtn.addEventListener("click", () => {
    navChefBtn.classList.add("active");
    navCookbookBtn.classList.remove("active");
    chefSection.classList.remove("hidden");
    cookbookSection.classList.add("hidden");
});

navCookbookBtn.addEventListener("click", () => {
    navCookbookBtn.classList.add("active");
    navChefBtn.classList.remove("active");
    cookbookSection.classList.remove("hidden");
    chefSection.classList.add("hidden");
    loadCookbook();
});

// ---------------- INGREDIENTS ----------------
function renderChips() {
    quickChips.innerHTML = "";
    QUICK_ITEMS.forEach((item) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip" + (selectedIngredients.includes(item) ? " selected" : "");
        btn.textContent = item;
        btn.onclick = () => toggleIngredient(item);
        quickChips.appendChild(btn);
    });
    renderSelectedTags();
}

function toggleIngredient(item) {
    if (selectedIngredients.includes(item)) {
        selectedIngredients = selectedIngredients.filter((i) => i !== item);
    } else {
        selectedIngredients.push(item);
    }
    renderChips();
}

function addCustomIngredients() {
    const raw = ingredientInput.value.trim();
    if (!raw) return;
    raw.split(",").forEach((part) => {
        const clean = part.trim();
        if (clean && !selectedIngredients.includes(clean)) {
            selectedIngredients.push(clean);
        }
    });
    ingredientInput.value = "";
    renderChips();
}

addIngredientBtn.addEventListener("click", addCustomIngredients);
ingredientInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
        e.preventDefault();
        addCustomIngredients();
    }
});

function renderSelectedTags() {
    selectedBox.innerHTML = "";
    selectedIngredients.forEach((item) => {
        const tag = document.createElement("span");
        tag.className = "tag";
        tag.innerHTML = `${escapeHtml(item)} <button type="button">&times;</button>`;
        tag.querySelector("button").onclick = () => toggleIngredient(item);
        selectedBox.appendChild(tag);
    });
}

// ---------------- AI RECIPE GENERATOR ----------------
generateBtn.addEventListener("click", async () => {
    generatorError.classList.add("hidden");

    if (selectedIngredients.length === 0) {
        generatorError.textContent = "Please select or add at least one ingredient.";
        generatorError.classList.remove("hidden");
        return;
    }

    generateBtn.disabled = true;
    generateBtn.textContent = "🤖 AI Chef is cooking up a recipe...";

    try {
        const res = await fetch("/api/generate-recipe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                ingredients: selectedIngredients,
                diet: document.getElementById("diet-select").value,
                cook_time: document.getElementById("time-select").value
            })
        });
        const data = await res.json();

        if (!res.ok) {
            generatorError.textContent = data.error || "Failed to generate recipe.";
            generatorError.classList.remove("hidden");
            return;
        }

        currentRecipe = data.recipe;
        displayRecipe(currentRecipe, data.source);
    } catch {
        generatorError.textContent = "Server error while generating recipe.";
        generatorError.classList.remove("hidden");
    } finally {
        generateBtn.disabled = false;
        generateBtn.textContent = "✨ Generate Recipe with AI";
    }
});

function displayRecipe(recipe, source) {
    document.getElementById("res-source").textContent = source;
    document.getElementById("res-title").textContent = recipe.title;
    document.getElementById("res-desc").textContent = recipe.description;
    document.getElementById("res-time").textContent = `⏱ ${recipe.cook_time}`;
    document.getElementById("res-difficulty").textContent = `📊 ${recipe.difficulty}`;
    document.getElementById("res-calories").textContent = `🔥 ${recipe.calories}`;
    document.getElementById("res-tip").textContent = recipe.tip;

    document.getElementById("res-ingredients").innerHTML =
        (recipe.ingredients || []).map((i) => `<li>${escapeHtml(i)}</li>`).join("");

    document.getElementById("res-steps").innerHTML =
        (recipe.steps || []).map((s) => `<li>${escapeHtml(s)}</li>`).join("");

    saveRecipeBtn.disabled = false;
    saveRecipeBtn.textContent = "💾 Save to Cookbook";
    recipeResult.classList.remove("hidden");
    recipeResult.scrollIntoView({ behavior: "smooth" });
}

// ---------------- COOKBOOK (SQLite CRUD) ----------------
saveRecipeBtn.addEventListener("click", async () => {
    if (!currentRecipe) return;
    saveRecipeBtn.disabled = true;

    const res = await fetch("/api/recipes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(currentRecipe)
    });

    if (res.ok) {
        saveRecipeBtn.textContent = "✅ Saved to Cookbook!";
        loadCookbook();
    } else {
        saveRecipeBtn.disabled = false;
    }
});

async function loadCookbook() {
    const res = await fetch("/api/recipes");
    if (!res.ok) return;
    const data = await res.json();
    savedRecipes = data.recipes || [];

    cookbookCount.textContent = savedRecipes.length;
    cookbookGrid.innerHTML = "";

    if (savedRecipes.length === 0) {
        cookbookEmpty.classList.remove("hidden");
        return;
    }

    cookbookEmpty.classList.add("hidden");
    savedRecipes.forEach((recipe) => {
        const card = document.createElement("div");
        card.className = "saved-card";
        card.innerHTML = `
            <div>
                <h3>${escapeHtml(recipe.title)}</h3>
                <p class="subtitle">${escapeHtml(recipe.description)}</p>
                <div class="meta-badges">
                    <span class="meta-pill">⏱ ${escapeHtml(recipe.cook_time)}</span>
                    <span class="meta-pill">🔥 ${escapeHtml(recipe.calories)}</span>
                </div>
            </div>
            <div class="saved-actions">
                <button class="btn-secondary view-btn" type="button">View Recipe</button>
                <button class="btn-danger delete-btn" type="button">Delete</button>
            </div>
        `;
        card.querySelector(".view-btn").onclick = () => openModal(recipe);
        card.querySelector(".delete-btn").onclick = () => deleteRecipe(recipe.id);
        cookbookGrid.appendChild(card);
    });
}

async function deleteRecipe(id) {
    const res = await fetch(`/api/recipes/${id}`, { method: "DELETE" });
    if (res.ok) loadCookbook();
}

function openModal(recipe) {
    modalBody.innerHTML = `
        <h2>${escapeHtml(recipe.title)}</h2>
        <p class="subtitle">${escapeHtml(recipe.description)}</p>
        <div class="meta-badges">
            <span class="meta-pill">⏱ ${escapeHtml(recipe.cook_time)}</span>
            <span class="meta-pill">📊 ${escapeHtml(recipe.difficulty)}</span>
            <span class="meta-pill">🔥 ${escapeHtml(recipe.calories)}</span>
        </div>
        <h3>Ingredients</h3>
        <ul style="padding-left:20px; margin:8px 0 16px; line-height:1.6;">
            ${recipe.ingredients.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}
        </ul>
        <h3>Steps</h3>
        <ol style="padding-left:20px; margin:8px 0 16px; line-height:1.6;">
            ${recipe.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}
        </ol>
        <div class="tip-box"><strong>👨‍🍳 Chef's Pro Tip:</strong> ${escapeHtml(recipe.tip)}</div>
    `;
    recipeModal.classList.remove("hidden");
}

modalClose.addEventListener("click", () => recipeModal.classList.add("hidden"));
recipeModal.addEventListener("click", (e) => {
    if (e.target === recipeModal) recipeModal.classList.add("hidden");
});

// Check login session on page load
checkSession();
