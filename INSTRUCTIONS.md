# 🤖 DeepZen AI Extension — Complete Setup Guide
### From Zero to Coding with AI (Step by Step)

---

## 📖 Table of Contents
1. [What Is This?](#what-is-this)
2. [What You Need Before Starting](#what-you-need)
3. [Step 1: Install VS Code](#step-1)
4. [Step 2: Install Node.js](#step-2)
5. [Step 3: Download the Extension](#step-3)
6. [Step 4: Get Your API Keys (Free to Start!)](#step-4)
7. [Step 5: Add Money to Your API Accounts](#step-5)
8. [Step 6: Set Up the Extension](#step-6)
9. [Step 7: Start Using It!](#step-7)
10. [How to Use Every Feature](#how-to-use)
11. [Cost Cheat Sheet](#costs)
12. [Troubleshooting](#troubleshooting)

---

<a id="what-is-this"></a>
## 🧐 What Is This?

DeepZen AI is a **free, open-source extension** for VS Code that adds AI-powered coding assistance.

Think of it like having 3 super-smart coding helpers:
- **Qwen 3.6** — Your everyday helper (fast and cheap) ⚡
- **DeepSeek V4 Pro** — Your debugging expert (smart and thorough) 🧠
- **GLM 5.1** — Your senior architect (the smartest, for hardest problems) 🏆

It can:
- ✅ Write code for you
- ✅ Fix bugs
- ✅ Answer coding questions
- ✅ Run commands
- ✅ Create and edit files
- ✅ Run tests
- ✅ Commit and push to GitHub
- ✅ Create Pull Requests
- ✅ Understand screenshots and images
- ✅ Auto-complete code as you type

---

<a id="what-you-need"></a>
## 🛒 What You Need Before Starting

| Item | Cost | Where to Get It |
|------|------|----------------|
| A computer (Windows, Mac, or Linux) | You already have this! | — |
| VS Code (code editor) | Free | https://code.visualstudio.com |
| Node.js (runs JavaScript) | Free | https://nodejs.org |
| Internet connection (for setup + API calls) | You have this! | — |
| API keys (3 accounts) | Free to sign up, pay-as-you-go | See Step 4 |
| ~$10-25/month for API usage | Pay only what you use | See Step 5 |

> 💡 The extension works **fully offline** after initial setup — no external CDN or cloud dependencies beyond the API calls themselves.

---

<a id="step-1"></a>
## 📥 Step 1: Install VS Code

1. Go to **https://code.visualstudio.com**
2. Click the big **"Download"** button
3. Open the downloaded file and install it
4. Open VS Code — you should see a welcome screen

> 💡 **Already have VS Code?** Skip to Step 2!

---

<a id="step-2"></a>
## 📥 Step 2: Install Node.js

1. Go to **https://nodejs.org**
2. Click the **"LTS"** (Long Term Support) button — this is the safe, stable version
3. Open the downloaded file and install it
4. To check it worked, open VS Code, press `` Ctrl+` `` (backtick) to open the terminal, and type:
   ```
   node --version
   ```
   You should see something like `v20.x.x`. If you do, it worked! ✅

---

<a id="step-3"></a>
## 📥 Step 3: Download & Install the Extension

1. Download or clone the `ai-coder-extension` folder
2. Unzip it to a folder (e.g., `C:\Projects\ai-coder-extension` or `~/Projects/ai-coder-extension`)
3. Open VS Code
4. Click **File → Open Folder** and select the `ai-coder-extension` folder
5. Open the terminal in VS Code (press `` Ctrl+` ``)
6. Type these commands one at a time:

```bash
npm install
```
Wait for it to finish (might take 1-2 minutes)...

```bash
npm run compile
```
Wait for it to finish...

7. Now press **F5** on your keyboard
8. A NEW VS Code window will open — this is your AI-powered editor! 🎉
9. You should see a **robot icon** 🤖 in the left sidebar

> ⚠️ **Before publishing:** Open `package.json` and change `"publisher": "your-name"` to your actual VS Code Marketplace publisher ID. See https://code.visualstudio.com/api/working-with-extensions/publishing-extension for details.

---

<a id="step-4"></a>
## 🔑 Step 4: Get Your API Keys

You need 3 API keys — one for each AI model. **Signing up is FREE.** You only pay when you use the AI.

### 🔑 Key 1: Qwen 3.6 (via Together.ai)

1. Go to **https://api.together.xyz**
2. Click **"Sign Up"**
3. Create an account (you can use Google sign-in)
4. After signing in, click your **profile icon** (top right) → **"Settings"**
5. Click **"API Keys"** in the left menu
6. Click **"Create API Key"**
7. Give it a name like "deepzen-ai"
8. **Copy the key** — it looks like: `tg_xxxxxxxxxxxxxxxxxxxxxxxx`
9. Save it somewhere safe (you'll need it in Step 6)

> 💡 Together.ai gives you **$5 free credits** when you sign up!

### 🔑 Key 2: DeepSeek V4 Pro

1. Go to **https://platform.deepseek.com**
2. Click **"Sign Up"** (top right)
3. Create an account with your email
4. After signing in, click **"API Keys"** in the left menu
5. Click **"Create New API Key"**
6. Give it a name like "deepzen-ai"
7. **Copy the key** — it looks like: `sk-xxxxxxxxxxxxxxxxxxxxxxxx`
8. Save it somewhere safe

> 💡 DeepSeek gives you **free credits** on signup too!

### 🔑 Key 3: GLM 5.1 (via Zhipu AI / Z.ai)

1. Go to **https://z.ai** (recommended for international users) or **https://open.bigmodel.cn**
2. Click **"Sign Up"**
3. Create an account
4. After signing in, go to the **"API Keys"** section
5. Click **"Create API Key"**
6. **Copy the key** — it looks like: `xxxxxxxx.yyyyyyyyyyyyyyyy` (two parts separated by a dot)
7. Save it somewhere safe

> ⚠️ The GLM key has a **dot (.)** in the middle — that's normal! Don't remove it.

---

<a id="step-5"></a>
## 💳 Step 5: Add Money to Your API Accounts

You only need to add money when you run out of free credits. Here's how:

### 💳 Together.ai (for Qwen 3.6)

1. Go to **https://api.together.xyz**
2. Sign in → Click your profile → **"Settings"**
3. Click **"Billing"** in the left menu
4. Click **"Add Payment Method"**
5. Enter your credit/debit card information
6. Set a **spending limit** (recommended: **$10/month** to start)
7. Click **"Save"**

**How much to add:** Start with $10. This gives you roughly:
- ~30-50 million tokens
- ~2-3 weeks of light daily use

### 💳 DeepSeek (for DeepSeek V4 Pro)

1. Go to **https://platform.deepseek.com**
2. Sign in → Click **"Billing"** or **"Top Up"** (充值)
3. Choose an amount:
   - $5 (good for trying it out)
   - $10 (recommended to start)
   - $25 (for heavy use)
4. Pay with credit card, PayPal, or crypto
5. Your balance shows up immediately

**How much to add:** Start with $10. This gives you roughly:
- ~10-15 million tokens
- ~1-2 weeks of light daily use

### 💳 Zhipu AI / Z.ai (for GLM 5.1)

1. Go to **https://z.ai** (International) or **https://open.bigmodel.cn** (China)
2. Sign in → Go to **"Billing"** or **"Billing Center"**
3. Click **"Top Up"**
4. Choose an amount:
   - $10 (recommended to start on z.ai)
   - ¥100 (recommended on bigmodel.cn)
5. Pay with card (z.ai) or Alipay/WeChat (bigmodel.cn)
6. Balance appears in your account

**How much to add:** Start with ~$10-15. GLM 5.1 is the most expensive model, so:
- Use it only for hard problems
- The extension's smart routing helps save money by only using GLM when needed

### 💰 Total to Get Started

| Account | Recommended Starting Amount | Lasts About |
|---------|---------------------------|-------------|
| Together.ai (Qwen) | $10 | 2-3 weeks |
| DeepSeek | $10 | 1-2 weeks |
| Zhipu AI (GLM) | $14 (¥100) | 2-4 weeks |
| **Total** | **~$34** | **2-4 weeks** |

After that, expect to spend **~$10-25/month** depending on how much you code.

---

<a id="step-6"></a>
## ⚙️ Step 6: Set Up the Extension

Now let's enter your API keys into the extension:

1. In VS Code, press **Ctrl+,** (comma) to open Settings
2. In the search bar at the top, type: **DeepZen AI**
3. You'll see several settings. Fill in these three:

| Setting | Paste Your Key |
|---------|---------------|
| **DeepZen AI: Qwen Api Key** | Your Together.ai key (starts with `tg_...`) |
| **DeepZen AI: Deepseek Api Key** | Your DeepSeek key (starts with `sk-...`) |
| **DeepZen AI: Glm Api Key** | Your Zhipu AI key (has a dot: `xxx.yyy`) |

4. That's it! Close settings. ✅

---

<a id="step-7"></a>
## 🚀 Step 7: Start Using It!

### Open the AI Chat
1. Click the **robot icon** 🤖 in the left sidebar
2. You'll see the chat panel
3. Type a message and press **Enter** to chat!

### Try These First:

**Say hello:**
```
Hi! What can you do?
```

**Ask it to explain code:**
```
What does this JavaScript code do?

function fibonacci(n) {
  if (n <= 1) return n;
  return fibonacci(n - 1) + fibonacci(n - 2);
}
```

**Ask it to write code:**
```
Write a Python function that checks if a string is a palindrome
```

**Use Agent Mode (Ctrl+Enter) to make it edit files:**
```
Create a new file called hello.py that prints "Hello World" and the current date
```

---

<a id="how-to-use"></a>
## 📚 How to Use Every Feature

### 💬 Chat Mode (Press Enter)
Just type and press Enter. The AI answers your question.

The AI **automatically sees** your current file, selected code, and any editor errors/warnings — you don't need to paste them manually.

**Good for:** Questions, explanations, code snippets, brainstorming.

### 🤖 Agent Mode (Press Ctrl+Enter)
The AI can actually DO things — read files, edit files, run commands, etc.

**Good for:** "Create a new component", "Fix this bug", "Add tests", "Commit and push".

### ⚡ Autocomplete (Automatic)
As you type code, you'll see gray "ghost text" suggestions. Press **Tab** to accept.

**Good for:** Writing code faster, completing function names, filling in boilerplate.

### 📸 Paste Screenshots (Ctrl+V in chat)
Copy a screenshot, click in the chat input, press Ctrl+V. The AI can see it!

**Works in both Chat and Agent mode** — the AI receives the actual image data for visual analysis.

**Good for:** "Why does my UI look like this?", "Fix this error" (paste error screenshot).

### 📎 Attach Images (Click 📎)
Click the paperclip button to attach image files.

### 🧭 Force a Specific Model
Type these at the start of your message:
- `/qwen` — Use the fast, cheap model
- `/deepseek` — Use the smart debugging model
- `/glm` — Use the strongest model (most expensive)

### 🔧 Right-Click Menu
1. Select some code in the editor
2. Right-click
3. Choose:
   - **DeepZen AI: Explain Code** — explains what the code does (auto-sends in chat mode)
   - **DeepZen AI: Fix Code** — finds and fixes bugs (auto-sends in agent mode)
   - **DeepZen AI: Refactor Code** — improves the code structure (auto-sends in agent mode)
   - **DeepZen AI: Generate Tests** — generates unit tests for the current file
   - **DeepZen AI: Generate Docs** — generates JSDoc/docstrings for exports

### ⌨️ All Keyboard Shortcuts

| Shortcut | What It Does |
|----------|-------------|
| **Enter** | Send chat message |
| **Ctrl+Enter** | Send as agent task (AI can edit files) |
| **Ctrl+V** (in chat) | Paste screenshot |
| **Ctrl+Shift+A** | Quick agent task from command palette |
| **Ctrl+Shift+M** | Switch AI model |
| **Ctrl+Shift+N** | Start new chat (clears history) |
| **Ctrl+Shift+G** | Smart commit (AI writes commit message) |
| **Ctrl+Shift+T** | Generate tests for current file |
| **Ctrl+Shift+I** | Turn autocomplete on/off |
| **Tab** | Accept autocomplete suggestion |
| **Escape** | Dismiss autocomplete suggestion |

---

<a id="costs"></a>
## 💰 Cost Cheat Sheet

### How Much Does Each Action Cost?

| Action | Model Used | Approximate Cost |
|--------|-----------|-----------------|
| Simple chat question | Qwen 3.6 | $0.0001 - $0.0005 |
| Code explanation | Qwen 3.6 | $0.0002 - $0.001 |
| Bug fix (agent mode) | DeepSeek V4 | $0.001 - $0.005 |
| Complex refactoring | DeepSeek V4 | $0.003 - $0.01 |
| Hard architecture task | GLM 5.1 | $0.005 - $0.02 |
| Full feature + tests + commit | Mixed | $0.01 - $0.05 |
| One autocomplete suggestion | DeepSeek V4 | $0.0001 |
| Paste a screenshot | Any | +$0.001 extra |

### Monthly Estimates

| How Much You Code | Monthly Cost |
|-------------------|-------------|
| 1-2 hours/day (weekends only) | **$5-8** |
| 2-3 hours/day (light) | **$10-12** |
| 4-6 hours/day (medium) | **$18-25** |
| 8+ hours/day (heavy) | **$30-50** |

### 💡 Money-Saving Tips
1. **Let smart routing work** — it automatically picks the cheapest model that can handle your task
2. **Use `/qwen` for simple questions** — it's 5-7x cheaper than GLM
3. **Only use `/glm` for really hard problems** — it's the most expensive
4. **Check the cost badge** — the top-right of the chat shows your session cost
5. **Click the cost in the status bar** — see breakdown by model

---

<a id="troubleshooting"></a>
## 🔧 Troubleshooting

### "I don't see the robot icon in the sidebar"
- Make sure you pressed **F5** to start the extension
- Check the bottom-left of VS Code for any error messages

### "API error 401"
- Your API key is wrong or expired
- Go to Settings (Ctrl+,), search "DeepZen AI", and re-enter your key
- Make sure you copied the FULL key (no missing characters)

### "API error 402" or "Insufficient balance"
- You ran out of credits — add more money (see Step 5)

### "API error 429" or "Rate limit"
- You're sending too many requests too fast
- Wait 30 seconds and try again
- The extension auto-retries, so this usually fixes itself

### "Autocomplete is slow"
- This is normal — it makes an API call each time
- If it's too slow, press Ctrl+Shift+I to turn it off
- You can still use chat and agent mode

### "Agent made a mistake"
- Click **"Reject"** when the diff preview appears
- Tell the agent what went wrong
- It will try a different approach

### "I want to start fresh"
- Press **Ctrl+Shift+N** to reset the chat
- This clears the conversation history and cost tracker

### Need More Help?
- Check the README.md file in the extension folder
- Open an issue on the GitHub repository

---

## 🎉 You're All Set!

Start with simple tasks and gradually try more complex ones as you get comfortable. The AI is here to help — don't be afraid to ask it anything!

**Quick start suggestions:**
1. Open any code file
2. Select some code
3. Right-click → "DeepZen AI: Explain Code"
4. Try asking the agent to add a feature or fix a bug

Happy coding! 🚀
