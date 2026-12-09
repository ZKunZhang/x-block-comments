(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const normalize = (text = "") =>
    text
      .normalize("NFKC")
      .replace(
        /(?:\s|\p{Cf}|<\s*(?:u\+?)?(?:200[b-f]?|202[a-e]?|206[0-4]?|feff)\s*>?|u\+(?:200[b-f]|202[a-e]|206[0-4]|feff)|\\u(?:200[b-f]|202[a-e]|206[0-4]|feff))+/giu,
        "",
      )
      .toLowerCase();

  const parseKeywords = (text) => [
    ...new Set(
      text
        .split(/[、,，;；\n|]+/)
        .map(normalize)
        .filter(Boolean),
    ),
  ];

  const addUnique = (target, items) => {
    for (const item of items) {
      if (!target.includes(item)) target.push(item);
    }
  };

  const matchKeywords = (text, keywords) => {
    const normalized = normalize(text || "");
    return keywords.filter((keyword) => normalized.includes(keyword));
  };

  const visible = (element) =>
    element &&
    element.getClientRects &&
    element.getClientRects().length > 0;

  const getUsername = (article) => {
    if (!article) return null;

    const links = [...article.querySelectorAll('a[href*="/status/"]')];

    for (const link of links) {
      const match = link.pathname.match(
        /^\/([A-Za-z0-9_]+)\/status\/\d+/,
      );

      if (match) {
        return match[1];
      }
    }

    return null;
  };

  const createDialog = (width, content) => {
    const dialog = document.createElement("dialog");

    dialog.style.cssText = `
      width:${width}px;
      max-width:calc(100% - 40px);
      padding:24px;
      border:0;
      border-radius:16px;
      color:#0f1419;
      box-shadow:0 12px 40px #0005;
    `;

    dialog.innerHTML = content;

    document.body.appendChild(dialog);

    return dialog;
  };

  const waitFor = async (
    selector,
    root = document,
    timeout = 3000,
  ) => {
    const end = Date.now() + timeout;

    while (Date.now() < end) {
      const elements = root.querySelectorAll(selector);

      for (const element of elements) {
        if (visible(element)) {
          return element;
        }
      }

      await wait(100);
    }

    return null;
  };

  const closeMenu = () => {
    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
      }),
    );
  };

  const showToast = (message) => {
    const toast = document.createElement("div");

    toast.textContent = message;

    toast.style.cssText = `
      position:fixed;
      top:24px;
      left:50%;
      z-index:2147483647;
      transform:translateX(-50%);
      padding:10px 18px;
      border-radius:20px;
      background:#0f1419;
      color:#fff;
      box-shadow:0 6px 20px #0004;
      font:14px/1.5 sans-serif;
    `;

    document.body.appendChild(toast);

    setTimeout(() => toast.remove(), 3500);
  };

  /*
   * 持续隐藏时间线和评论区广告；保留 DOM，避免干扰 X 的列表更新。
   */

  const hiddenAdSelector = "[data-x-ad-hidden]";
  const adItemSelector = '[data-testid="cellInnerDiv"], article';
  const adContentSelector = [
    '[data-testid="tweetText"]',
    '[data-testid="User-Name"]',
    '[data-testid="card.wrapper"]',
    '[data-testid="quoteTweet"]',
    "a",
    '[role="link"]',
  ].join(", ");
  const adLabels = new Set(
    [
      "ad",
      "promoted",
      "promoted post",
      "promoted tweet",
      "sponsored",
      "广告",
      "廣告",
      "推广",
      "推廣",
      "赞助",
      "贊助",
    ].map(normalize),
  );

  // 容器、展示像素及推广图标参考 EasyList 的 X 规则：
  // https://github.com/easylist/easylist/blob/master/easylist/easylist_specific_hide.txt
  const adMarkerSelector = [
    '[data-testid="promotedIndicator"]',
    '[data-testid="promotedTweet"]',
    '[data-testid="placementTracking"] [data-testid$="-impression-pixel"]',
    '[data-testid="placementTracking"] path[d$="10H8.996V8h7v7z"]',
    'div[data-testid="cellInnerDiv"] > div > div[class] > div[class][data-testid="placementTracking"]',
  ].join(", ");

  const isAdItem = (item) => {
    const outsideContent = (element) => !element.closest(adContentSelector);

    if ([...item.querySelectorAll(adMarkerSelector)].some(outsideContent)) {
      return true;
    }

    // 只匹配独立标签，不按整条帖子的文本判断广告。
    return [...item.querySelectorAll("span, [aria-label]")].some((element) => {
      if (!outsideContent(element)) return false;

      return (
        adLabels.has(normalize(element.getAttribute("aria-label") || "")) ||
        (element.childElementCount === 0 &&
          adLabels.has(normalize(element.textContent)))
      );
    });
  };

  const createAdCleaner = (button) => {
    let enabled = false;
    let timer = null;
    const hiddenItems = new Set();
    const style = document.createElement("style");

    style.textContent = `${hiddenAdSelector} { display: none !important; }`;
    document.head.appendChild(style);

    const updateButton = () => {
      const label = enabled
        ? `广告清理：开（${hiddenItems.size}）`
        : "广告清理：关";

      if (button.textContent !== label) button.textContent = label;
      button.setAttribute("aria-pressed", String(enabled));
      button.title =
        "自动隐藏时间线和评论区广告，括号内为当前已隐藏数量；关闭可恢复显示";
    };

    const scan = () => {
      timer = null;
      if (!enabled) return;

      const nextHidden = new Set();

      for (const item of document.querySelectorAll(adItemSelector)) {
        const cell = item.closest('[data-testid="cellInnerDiv"]');

        // 单帖隐藏整格以减少空白；多帖会话只处理各自的 article。
        if (cell) {
          const articleCount = cell.querySelectorAll("article").length;
          if (item === cell && articleCount > 1) continue;
          if (item !== cell && articleCount <= 1) continue;
        }

        if (isAdItem(item)) nextHidden.add(item);
      }

      // 虚拟列表可能把同一个节点复用于普通内容，必须重新判断并恢复。
      for (const item of hiddenItems) {
        if (!nextHidden.has(item)) {
          item.removeAttribute("data-x-ad-hidden");
          hiddenItems.delete(item);
        }
      }

      for (const item of nextHidden) {
        if (!item.hasAttribute("data-x-ad-hidden")) {
          item.setAttribute("data-x-ad-hidden", "");
        }
        hiddenItems.add(item);
      }

      updateButton();
    };

    const touchesItems = (node) => {
      const element = node.nodeType === 1 ? node : node.parentElement;
      return (
        element &&
        (element.closest(adItemSelector) ||
          element.querySelector(adItemSelector))
      );
    };

    const observer = new MutationObserver((records) => {
      if (timer !== null || !enabled) return;

      const relevant = records.some(
        (record) =>
          touchesItems(record.target) ||
          [...record.addedNodes, ...record.removedNodes].some(touchesItems),
      );

      if (relevant) timer = setTimeout(scan, 150);
    });

    const setEnabled = (value) => {
      enabled = value;
      observer.disconnect();
      clearTimeout(timer);
      timer = null;

      if (enabled) {
        scan();
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ["data-testid", "aria-label", "d", "class"],
        });
      } else {
        for (const item of hiddenItems)
          item.removeAttribute("data-x-ad-hidden");
        hiddenItems.clear();
        updateButton();
      }
    };

    button.onclick = () => setEnabled(!enabled);
    setEnabled(true);

    return () => {
      setEnabled(false);
      style.remove();
      button.onclick = null;
    };
  };

  /*
   * 默认关键词
   */

  const defaultComments = parseKeywords(`
    福不黑、太涩、只入身体、主页能、没我骚、没她好看、比我骚、sao的很
    比她sao、sao货、nobody is sauer、给你看福、不信你看、这个瓜、因为这个吧、那一夜拒绝我、只进入身体、不进入生活、不是人机、那一夜你
  `);

  const defaultNicknames = parseKeywords(`
    同城、主人、母狗、破处、主页、固炮、固泡、炮友、萢友
    寻欢、纯情小、私处、处男、线下、需要哥哥、约炮、p友
    约p、免费、无偿、男大、真实、上门、选妃、可约、皆宜、昼夜
  `);

  const filterFields = [
    {
      key: "nicknames",
      label: "昵称关键词",
      rows: 4,
      defaults: defaultNicknames,
    },
    {
      key: "comments",
      label: "评论关键词",
      rows: 8,
      defaults: defaultComments,
    },
  ];

  const getFilters = () =>
    new Promise((resolve) => {
      const dialog = createDialog(
        440,
        `
        <form
          method="dialog"
          style="display:grid;gap:10px;font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif"
        >
          <b style="font-size:20px">
            批量屏蔽评论账号
          </b>

          ${filterFields
            .map(
              ({ key, label, rows, defaults }) => `
                <label>
                  ${label}（用、分隔）
                </label>

                <textarea
                  data-field="${key}"
                  rows="${rows}"
                  style="
                    padding:10px;
                    resize:vertical;
                    border:1px solid #cfd9de;
                    border-radius:8px
                  "
                >${defaults.join("、")}</textarea>
              `,
            )
            .join("")}

          <small style="color:#536471">
            昵称或任一评论关键词命中即会被列入待屏蔽账号。
          </small>

          <div
            style="
              display:flex;
              justify-content:flex-end;
              gap:10px
            "
          >
            <button
              value="cancel"
              style="
                padding:8px 16px;
                border:1px solid #cfd9de;
                border-radius:20px;
                background:#fff
              "
            >
              取消
            </button>

            <button
              value="submit"
              style="
                padding:8px 16px;
                border:0;
                border-radius:20px;
                background:#0f1419;
                color:#fff
              "
            >
              查找账号
            </button>
          </div>
        </form>
        `,
      );

      dialog.addEventListener("close", () => {
        const result =
          dialog.returnValue === "submit"
            ? Object.fromEntries(
                filterFields.map(({ key }) => [
                  key,
                  parseKeywords(
                    dialog.querySelector(
                      `[data-field="${key}"]`,
                    ).value,
                  ),
                ]),
              )
            : null;

        dialog.remove();

        resolve(result);
      });

      dialog.showModal();
    });

  /*
   * 等评论加载
   */

  const contentSelector =
    'article [data-testid="tweetText"], article [data-testid="User-Name"]';

  const waitForComments = (timeout = 8000) =>
    new Promise((resolve) => {
      const ready = () =>
        document.querySelector(contentSelector);

      if (ready()) {
        resolve(true);
        return;
      }

      const observer = new MutationObserver(() => {
        if (ready()) {
          observer.disconnect();
          clearTimeout(timer);
          resolve(true);
        }
      });

      observer.observe(document.body, {
        childList: true,
        subtree: true,
      });

      const timer = setTimeout(() => {
        observer.disconnect();
        resolve(false);
      }, timeout);
    });

  /*
   * 根据用户名寻找评论
   */

  const findArticleByUsername = (username) => {
    const articles = [
      ...document.querySelectorAll("article"),
    ];

    for (const article of articles) {
      if (article.closest(hiddenAdSelector)) continue;

      const currentUsername = getUsername(article);

      if (
        currentUsername &&
        currentUsername.toLowerCase() ===
          username.toLowerCase()
      ) {
        return article;
      }
    }

    return null;
  };

  /*
   * 找菜单按钮
   */

  const findCaretButton = (article) => {
    if (!article) return null;

    const selectors = [
      '[data-testid="caret"]',
      'button[aria-haspopup="menu"]',
      'button[aria-label*="More"]',
      'button[aria-label*="更多"]',
    ];

    for (const selector of selectors) {
      const elements = [
        ...article.querySelectorAll(selector),
      ];

      for (const element of elements) {
        if (visible(element)) {
          return element;
        }
      }
    }

    return null;
  };

  /*
   * 识别菜单项文字
   */

  const findMenuItemByText = (
    menu,
    patterns,
  ) => {
    if (!menu) return null;

    const items = [
      ...menu.querySelectorAll(
        '[role="menuitem"], [data-testid], div[tabindex="0"]',
      ),
    ];

    for (const item of items) {
      if (!visible(item)) continue;

      const text = normalize(item.textContent);

      if (
        patterns.some((pattern) =>
          text.includes(normalize(pattern)),
        )
      ) {
        return item;
      }
    }

    return null;
  };

  /*
   * 找屏蔽按钮
   */

  const findBlockButton = (menu) => {
    if (!menu) return null;

    const testIds = [
      "block",
      "blockUser",
    ];

    for (const testId of testIds) {
      const element = menu.querySelector(
        `[data-testid="${testId}"]`,
      );

      if (element && visible(element)) {
        return element;
      }
    }

    return findMenuItemByText(menu, [
      "block @",
      "block",
      "屏蔽 @",
      "屏蔽",
      "封锁",
    ]);
  };

  /*
   * 判断是否已经屏蔽
   */

  const findUnblockButton = (menu) => {
    if (!menu) return null;

    const testIds = [
      "unblock",
      "unblockUser",
    ];

    for (const testId of testIds) {
      const element = menu.querySelector(
        `[data-testid="${testId}"]`,
      );

      if (element && visible(element)) {
        return element;
      }
    }

    return findMenuItemByText(menu, [
      "unblock",
      "取消屏蔽",
      "解除屏蔽",
      "取消封锁",
    ]);
  };

  /*
   * 找确认按钮
   */

  const findConfirmButton = async (
    timeout = 4000,
  ) => {
    const end = Date.now() + timeout;

    while (Date.now() < end) {
      const selectors = [
        '[data-testid="confirmationSheetConfirm"]',
        '[data-testid="confirmationSheetDialog"] button',
        '[role="dialog"] button',
      ];

      for (const selector of selectors) {
        const elements = [
          ...document.querySelectorAll(selector),
        ];

        for (const element of elements) {
          if (!visible(element)) continue;

          const text = normalize(element.textContent);

          if (
            selector.includes(
              "confirmationSheetConfirm",
            ) ||
            text === "block" ||
            text.includes("屏蔽") ||
            text.includes("封锁") ||
            text.includes("确认")
          ) {
            return element;
          }
        }
      }

      await wait(100);
    }

    return null;
  };

  /*
   * 屏蔽单个账号
   */

  const blockAccount = async (username) => {
    let article = findArticleByUsername(username);

    if (!article) {
      throw new Error(
        "找不到该账号的评论，页面可能已重新渲染",
      );
    }

    article.scrollIntoView({
      behavior: "auto",
      block: "center",
    });

    await wait(500);

    article = findArticleByUsername(username);

    if (!article) {
      throw new Error(
        "滚动后找不到该账号的评论",
      );
    }

    /*
     * 最多尝试 3 次
     */

    for (
      let attempt = 1;
      attempt <= 3;
      attempt += 1
    ) {
      try {
        closeMenu();

        await wait(200);

        /*
         * 每次重新找 article
         */

        article =
          findArticleByUsername(username) ||
          article;

        const caret =
          findCaretButton(article);

        if (!caret) {
          throw new Error(
            "找不到评论右上角菜单按钮",
          );
        }

        caret.click();

        /*
         * 等菜单出现
         */

        const menu = await waitFor(
          '[role="menu"]',
          document,
          3000,
        );

        if (!menu) {
          throw new Error(
            "评论菜单没有弹出",
          );
        }

        /*
         * 已经屏蔽过
         */

        const unblock =
          findUnblockButton(menu);

        if (unblock) {
          closeMenu();
          return "skipped";
        }

        /*
         * 找屏蔽
         */

        const block =
          findBlockButton(menu);

        if (!block) {
          console.warn(
            `第 ${attempt} 次未找到屏蔽选项`,
            {
              username,
              menuText: menu.textContent,
              menuHTML: menu.innerHTML,
            },
          );

          closeMenu();

          if (attempt === 3) {
            throw new Error(
              "找不到屏蔽选项",
            );
          }

          await wait(400);

          continue;
        }

        block.click();

        /*
         * 等确认窗口
         */

        const confirmBlock =
          await findConfirmButton(4000);

        if (!confirmBlock) {
          throw new Error(
            "找不到屏蔽确认按钮",
          );
        }

        confirmBlock.click();

        /*
         * 给 X 一点时间更新 DOM
         */

        await wait(1300);

        return "blocked";
      } catch (error) {
        closeMenu();

        if (attempt === 3) {
          throw error;
        }

        console.warn(
          `@${username} 第 ${attempt} 次尝试失败：`,
          error.message,
        );

        await wait(500);
      }
    }

    throw new Error("未知屏蔽失败");
  };

  /*
   * 主逻辑
   */

  const runBlocker = async (
    automatic = false,
  ) => {
    const filters = automatic
      ? {
          nicknames: defaultNicknames,
          comments: defaultComments,
        }
      : await getFilters();

    if (!filters) {
      console.log("已取消。");
      return;
    }

    const {
      nicknames,
      comments,
    } = filters;

    if (
      !nicknames.length &&
      !comments.length
    ) {
      console.warn(
        "请至少填写一个昵称或评论关键词。",
      );
      return;
    }

    if (!(await waitForComments())) {
      console.warn(
        "页面中还没有评论，请展开或加载评论后重试。",
      );

      return;
    }

    const articles = [
      ...document.querySelectorAll("article"),
    ];

    const accountMap = new Map();

    for (const article of articles) {
      if (article.closest(hiddenAdSelector)) continue;

      const username =
        getUsername(article);

      if (!username) continue;

      const nameText =
        article.querySelector(
          '[data-testid="User-Name"]',
        )?.textContent || "";

      const commentText =
        article.querySelector(
          '[data-testid="tweetText"]',
        )?.textContent || "";

      const matchedNames =
        matchKeywords(
          nameText,
          nicknames,
        );

      const matchedComments =
        matchKeywords(
          commentText,
          comments,
        );

      if (
        !matchedNames.length &&
        !matchedComments.length
      ) {
        continue;
      }

      const saved =
        accountMap.get(username) || {
          username,
          matchedNames: [],
          matchedComments: [],
        };

      addUnique(
        saved.matchedNames,
        matchedNames,
      );

      addUnique(
        saved.matchedComments,
        matchedComments,
      );

      accountMap.set(
        username,
        saved,
      );
    }

    const uniqueAccounts = [
      ...accountMap.values(),
    ];

    if (!uniqueAccounts.length) {
      console.warn(
        `已检查 ${articles.length} 条已加载内容，没有找到匹配账号。`,
      );

      return;
    }

    /*
     * 确认列表
     */

    const reviewAccounts = () =>
      new Promise((resolve) => {
        const dialog =
          createDialog(
            560,
            `
            <form
              method="dialog"
              style="font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif"
            >
              <b style="font-size:20px">
                确认待屏蔽账号
              </b>

              <div
                data-count
                style="
                  margin:6px 0 12px;
                  color:#536471
                "
              ></div>

              <div
                data-list
                style="
                  display:grid;
                  gap:8px;
                  max-height:55vh;
                  overflow:auto
                "
              ></div>

              <div
                style="
                  display:flex;
                  justify-content:flex-end;
                  gap:10px;
                  margin-top:16px
                "
              >
                <button
                  value="cancel"
                  style="
                    padding:8px 16px;
                    border:1px solid #cfd9de;
                    border-radius:20px;
                    background:#fff
                  "
                >
                  取消
                </button>

                <button
                  value="submit"
                  style="
                    padding:8px 16px;
                    border:0;
                    border-radius:20px;
                    background:#0f1419;
                    color:#fff
                  "
                >
                  屏蔽选中账号
                </button>
              </div>
            </form>
            `,
          );

        const list =
          dialog.querySelector(
            "[data-list]",
          );

        const updateCount = () => {
          const count =
            list.querySelectorAll(
              "input:checked",
            ).length;

          dialog.querySelector(
            "[data-count]",
          ).textContent =
            `已选择 ${count} / ${uniqueAccounts.length} 个账号，可取消勾选或移除。`;
        };

        uniqueAccounts.forEach(
          (account, index) => {
            const row =
              document.createElement(
                "div",
              );

            row.style.cssText = `
              display:flex;
              align-items:flex-start;
              gap:10px;
              padding:10px;
              border:1px solid #eff3f4;
              border-radius:10px;
            `;

            const checkbox =
              document.createElement(
                "input",
              );

            checkbox.type =
              "checkbox";

            checkbox.checked =
              true;

            checkbox.dataset.index =
              index;

            checkbox.onchange =
              updateCount;

            const info =
              document.createElement(
                "div",
              );

            info.style.cssText =
              "flex:1;min-width:0";

            const title =
              document.createElement(
                "b",
              );

            title.textContent =
              `@${account.username}`;

            const reason =
              document.createElement(
                "div",
              );

            reason.style.cssText =
              "margin-top:3px;color:#536471;word-break:break-all";

            reason.textContent = [
              account.matchedNames
                .length &&
                `昵称：${account.matchedNames.join(
                  "、",
                )}`,

              account.matchedComments
                .length &&
                `评论：${account.matchedComments.join(
                  "、",
                )}`,
            ]
              .filter(Boolean)
              .join("；");

            const remove =
              document.createElement(
                "button",
              );

            remove.type =
              "button";

            remove.textContent =
              "移除";

            remove.onclick = () => {
              row.remove();
              updateCount();
            };

            info.append(
              title,
              reason,
            );

            row.append(
              checkbox,
              info,
              remove,
            );

            list.appendChild(row);
          },
        );

        dialog.addEventListener(
          "close",
          () => {
            const selected =
              dialog.returnValue ===
              "submit"
                ? [
                    ...list.querySelectorAll(
                      "input:checked",
                    ),
                  ].map(
                    (item) =>
                      uniqueAccounts[
                        Number(
                          item.dataset
                            .index,
                        )
                      ],
                  )
                : null;

            dialog.remove();

            resolve(selected);
          },
        );

        updateCount();

        dialog.showModal();
      });

    const accountsToBlock =
      automatic
        ? uniqueAccounts
        : await reviewAccounts();

    if (!accountsToBlock) {
      console.log(
        "已取消，没有屏蔽任何账号。",
      );

      return;
    }

    if (!accountsToBlock.length) {
      console.log(
        "没有选择需要屏蔽的账号。",
      );

      return;
    }

    /*
     * 进度窗口
     */

    const progress =
      document.createElement("div");

    progress.style.cssText = `
      position:fixed;
      right:20px;
      bottom:20px;
      z-index:2147483647;
      min-width:280px;
      padding:16px;
      border-radius:12px;
      background:#0f1419;
      color:#fff;
      box-shadow:0 8px 30px #0005;
      font:14px/1.6 sans-serif;
    `;

    progress.innerHTML = `
      <b>正在批量屏蔽</b>
      <div data-status></div>
      <button
        style="
          float:right;
          margin-top:8px
        "
      >
        停止
      </button>
    `;

    document.body.appendChild(
      progress,
    );

    let stopped = false;

    progress.querySelector(
      "button",
    ).onclick = () => {
      stopped = true;

      progress.querySelector(
        "[data-status]",
      ).textContent =
        "正在停止…";
    };

    const result = {
      已屏蔽: [],
      已跳过: [],
      失败: [],
    };

    /*
     * 一个个处理
     */

    for (
      let index = 0;
      index <
      accountsToBlock.length;
      index += 1
    ) {
      if (stopped) break;

      const { username } =
        accountsToBlock[index];

      progress.querySelector(
        "[data-status]",
      ).textContent =
        `${index + 1}/${accountsToBlock.length}　正在处理 @${username}`;

      try {
        const status =
          await blockAccount(
            username,
          );

        const key =
          status === "blocked"
            ? "已屏蔽"
            : "已跳过";

        result[key].push(
          `@${username}`,
        );

        console.log(
          `${
            status === "blocked"
              ? "✅ 已屏蔽"
              : "⏭️ 已屏蔽过"
          } @${username}`,
        );
      } catch (error) {
        result.失败.push({
          username,
          reason:
            error.message,
        });

        console.warn(
          `❌ @${username} 屏蔽失败：${error.message}`,
        );

        closeMenu();

        await wait(500);
      }

      /*
       * 不要操作太快
       */

      await wait(500);
    }

    progress.remove();

    showToast(
      `${
        stopped
          ? "已停止"
          : "处理完成"
      }：成功 ${
        result.已屏蔽.length
      }，跳过 ${
        result.已跳过.length
      }，失败 ${
        result.失败.length
      }`,
    );

    console.log(
      "处理完成",
      result,
    );
  };

  /*
   * 删除旧按钮，避免重复运行脚本出现两个 UI
   */

  const oldControls =
    document.querySelector(
      "[data-x-comment-blocker]",
    );

  if (oldControls) {
    oldControls.dispatchEvent(new Event("x-comment-blocker-cleanup"));
    oldControls.remove();
  }

  /*
   * 创建控制按钮
   */

  const controls =
    document.createElement("div");

  controls.dataset.xCommentBlocker =
    "";

  controls.style.cssText = `
    position:fixed;
    right:20px;
    bottom:20px;
    z-index:2147483646;
    display:flex;
    flex-direction:column;
    margin:-5px;
    padding:10px;
    border-radius:16px;
    background:#fff;
    box-shadow:0 8px 30px #0004;
    font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
  `;

  controls.innerHTML = `
    <button
      data-ads
      style="
        margin:5px;
        padding:9px 16px;
        border:1px solid #cfd9de;
        border-radius:20px;
        background:#fff;
        color:#0f1419;
        cursor:pointer
      "
    >
      广告清理
    </button>

    <button
      data-auto
      style="
        margin:5px;
        padding:9px 16px;
        border:0;
        border-radius:20px;
        background:#0f1419;
        color:#fff;
        cursor:pointer
      "
    >
      自动屏蔽
    </button>

    <button
      data-settings
      style="
        margin:5px;
        padding:9px 16px;
        border:1px solid #cfd9de;
        border-radius:20px;
        background:#fff;
        color:#0f1419;
        cursor:pointer
      "
    >
      筛选设置
    </button>
  `;

  document.body.appendChild(
    controls,
  );

  const cleanupAds = createAdCleaner(controls.querySelector("[data-ads]"));
  controls.addEventListener("x-comment-blocker-cleanup", cleanupAds, {
    once: true,
  });

  let running = false;

  const start = async (
    automatic,
  ) => {
    if (running) {
      showToast(
        "正在处理，请稍候。",
      );

      return;
    }

    running = true;

    const buttons =
      controls.querySelectorAll(
        "button",
      );

    buttons.forEach(
      (button) =>
        (button.disabled =
          true),
    );

    try {
      await runBlocker(
        automatic,
      );
    } catch (error) {
      console.error(
        "批量屏蔽执行失败",
        error,
      );

      showToast(
        `执行失败：${error.message}`,
      );
    } finally {
      running = false;

      buttons.forEach(
        (button) =>
          (button.disabled =
            false),
      );
    }
  };

  controls.querySelector(
    "[data-auto]",
  ).onclick = () =>
    start(true);

  controls.querySelector(
    "[data-settings]",
  ).onclick = () =>
    start(false);

  showToast(
    "批量屏蔽工具已加载，广告清理已开启。",
  );

  console.log(
    "✅ X 批量屏蔽脚本加载完成",
  );
})();
