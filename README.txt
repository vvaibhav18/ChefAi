ChefAI — Smart Fridge Recipe Generator (Setup Guide)
====================================================

1. Extract this ZIP folder anywhere on your computer.
2. Open VS Code -> File -> Open Folder -> select the extracted "chefai-project" folder.
3. Open the VS Code Terminal (Press Ctrl + ~ or click Terminal -> New Terminal).
4. Install Python packages:
      pip install -r requirements.txt
5. (Optional for Live AI) Open the .env file and paste your free Google Gemini API key from https://aistudio.google.com/
   Note: Even without an API key, the built-in Offline Smart Fallback will still generate recipes so your demo never fails!
6. Run the backend server:
      python app.py
7. Open your browser and go to:
      http://127.0.0.1:5000
