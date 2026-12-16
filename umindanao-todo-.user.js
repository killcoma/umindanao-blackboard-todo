// ==UserScript==
// @name         UMindanao Blackboard Ultra - To Do ("Himua ni dawg")
// @namespace    http://example.com/
// @version      1.9
// @description  Adds a "To Do" tab ("Himua ni dawg") to UMindanao Blackboard Ultra with dynamic semester/term dropdown filtering, ignore lists, keep-alive, and fast course landing.
// @match        https://umindanao.blackboard.com/ultra/*
// @grant        GM_addStyle
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const BASE_URL = 'https://umindanao.blackboard.com';
    const STORAGE_KEY_ITEMS = 'bb_ignored_items_v1';
    const STORAGE_KEY_COURSES = 'bb_ignored_courses_v1';
    const STORAGE_KEY_TERM_FILTER = 'bb_selected_term_v1';

    let cachedTasks = null;

    // 1. Redirect initial landing from Institution Page straight to Courses
    if (window.location.pathname === '/ultra/institution-page' && !sessionStorage.getItem('bb_landed')) {
        sessionStorage.setItem('bb_landed', '1');
        window.location.replace(`${BASE_URL}/ultra/course`);
        return;
    }

    // 2. Session Keep-Alive (pings every 10 minutes to prevent timeout)
    setInterval(() => {
        fetch(`${BASE_URL}/learn/api/public/v1/users/me`, {
            credentials: 'include'
        }).catch(function () {});
    }, 10 * 60 * 1000);

    // 3. To Do Button, Dropdown & Modal Styles
    GM_addStyle(`
        #bb-unfinished-float {
            position: fixed;
            bottom: 22px;
            right: 22px;
            z-index: 99999;
            background-color: #800000;
            color: #ffffff !important;
            border: 2px solid #f5b400;
            border-radius: 24px;
            padding: 10px 18px;
            font-family: system-ui, -apple-system, sans-serif;
            font-size: 14px;
            font-weight: 700;
            cursor: pointer;
            box-shadow: 0 4px 14px rgba(0,0,0,0.35);
        }
        #bb-unfinished-float:hover {
            background-color: #9e0000;
        }
        #bb-unfinished-sidebar-item {
            cursor: pointer;
            list-style: none;
        }
        #bb-unfinished-sidebar-item a {
            display: flex;
            align-items: center;
            padding: 12px 16px;
            color: #ffffff !important;
            text-decoration: none;
            font-size: 14px;
            gap: 12px;
        }
        #bb-unfinished-sidebar-item a:hover {
            background-color: rgba(255, 255, 255, 0.12);
        }
        #bb-modal-title {
            color: #ffffff !important;
            margin: 0;
            font-size: 18px;
            font-weight: 700;
        }
        #bb-term-select {
            background-color: #5c0000;
            color: #ffffff;
            border: 1px solid rgba(255, 255, 255, 0.35);
            border-radius: 5px;
            padding: 6px 10px;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            outline: none;
            max-width: 240px;
        }
        #bb-term-select option {
            background-color: #2b0000;
            color: #ffffff;
        }
        .bb-action-btn {
            border: none;
            border-radius: 5px;
            padding: 6px 10px;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            white-space: nowrap;
        }
        .bb-ignore-item-btn {
            background: #e5e7eb;
            color: #374151 !important;
        }
        .bb-ignore-item-btn:hover {
            background: #d1d5db;
        }
        .bb-ignore-course-btn {
            background: #fee2e2;
            color: #991b1b !important;
        }
        .bb-ignore-course-btn:hover {
            background: #fecaca;
        }
    `);

    function getStoredSet(key) {
        try {
            return new Set(JSON.parse(localStorage.getItem(key) || '[]'));
        } catch (e) {
            return new Set();
        }
    }

    function saveStoredSet(key, set) {
        localStorage.setItem(key, JSON.stringify([...set]));
    }

    // Extract modular academic term tag from UMindanao course names
    // e.g. "GE3(3260);2026-2027_1STSEM-1STTERM" -> "2026-2027_1STSEM-1STTERM"
    function extractTermTag(courseName) {
        if (!courseName) return 'Other / Uncategorized';
        const semiMatch = courseName.match(/;\s*([0-9]{4}-[0-9]{4}_[^\s,;]+)/i);
        if (semiMatch && semiMatch[1]) return semiMatch[1].toUpperCase();

        const semMatch = courseName.match(/([0-9]{4}-[0-9]{4}_[A-Z0-9_-]+)/i);
        if (semMatch && semMatch[1]) return semMatch[1].toUpperCase();

        const shortSemMatch = courseName.match(/((?:1ST|2ND|3RD|SUMMER)[A-Z0-9_-]*SEM[A-Z0-9_-]*)/i);
        if (shortSemMatch && shortSemMatch[1]) return shortSemMatch[1].toUpperCase();

        return 'Other / Uncategorized';
    }

    // 4. Fetch Unfinished Activities
    async function fetchUnfinishedActivities(forceRefresh = false) {
        if (cachedTasks && !forceRefresh) return cachedTasks;

        const meRes = await fetch(`${BASE_URL}/learn/api/public/v1/users/me`, { credentials: 'include' });
        if (!meRes.ok) throw new Error(`Session check failed (HTTP ${meRes.status}).`);
        const me = await meRes.json();

        const memRes = await fetch(
            `${BASE_URL}/learn/api/public/v1/users/${me.id}/courses?limit=100&availability.available=Yes`,
            { credentials: 'include' }
        );
        if (!memRes.ok) throw new Error(`Course list failed (HTTP ${memRes.status}).`);
        const memData = await memRes.json();
        const memberships = (memData.results || []).filter(m => m.courseRoleId === 'Student');

        const unfinished = [];

        await Promise.all(
            memberships.map(async (m) => {
                try {
                    const courseRes = await fetch(
                        `${BASE_URL}/learn/api/public/v1/courses/${m.courseId}`,
                        { credentials: 'include' }
                    );
                    const course = await courseRes.json();
                    const cName = course.name || m.courseId;
                    const termTag = extractTermTag(cName);

                    const colsRes = await fetch(
                        `${BASE_URL}/learn/api/public/v2/courses/${m.courseId}/gradebook/columns?limit=100`,
                        { credentials: 'include' }
                    );
                    if (!colsRes.ok) return;
                    const colsData = await colsRes.json();

                    for (const col of colsData.results || []) {
                        if (!col.contentId || (col.grading && col.grading.type === 'Calculated')) continue;
                        if (col.availability && col.availability.available === 'No') continue;

                        const userGradeRes = await fetch(
                            `${BASE_URL}/learn/api/public/v2/courses/${m.courseId}/gradebook/columns/${col.id}/users/${me.id}`,
                            { credentials: 'include' }
                        );

                        let isSubmitted = false;
                        if (userGradeRes.ok) {
                            const gradeInfo = await userGradeRes.json();
                            if (
                                gradeInfo.score !== undefined ||
                                gradeInfo.exempt === true ||
                                gradeInfo.status === 'NeedsGrading' ||
                                gradeInfo.status === 'Graded'
                            ) {
                                isSubmitted = true;
                            }
                        }

                        if (!isSubmitted) {
                            unfinished.push({
                                itemKey: `${m.courseId}::${col.id}`,
                                courseId: m.courseId,
                                courseName: cName,
                                termTag: termTag,
                                title: col.name,
                                due: (col.grading && col.grading.due) ? new Date(col.grading.due) : null,
                                points: (col.score && col.score.possible !== undefined) ? col.score.possible : '-'
                            });
                        }
                    }
                } catch (err) {
                    console.warn('Skipped course:', m.courseId, err);
                }
            })
        );

        unfinished.sort((a, b) => {
            if (a.due && b.due) return a.due - b.due;
            if (a.due) return -1;
            if (b.due) return 1;
            return a.courseName.localeCompare(b.courseName);
        });

        cachedTasks = unfinished;
        return unfinished;
    }

    // Populate the modular Term dropdown from discovered course terms
    function populateTermDropdown(allItems) {
        const select = document.getElementById('bb-term-select');
        if (!select) return 'ALL';

        const uniqueTerms = [...new Set(allItems.map(i => i.termTag))].sort((a, b) => {
            if (a === 'Other / Uncategorized') return 1;
            if (b === 'Other / Uncategorized') return -1;
            return b.localeCompare(a); // Newest academic year/sem first
        });

        const latestTerm = uniqueTerms.find(t => t !== 'Other / Uncategorized') || 'ALL';
        const savedChoice = localStorage.getItem(STORAGE_KEY_TERM_FILTER) || 'LATEST';

        select.innerHTML = '';

        const autoOpt = document.createElement('option');
        autoOpt.value = 'LATEST';
        autoOpt.textContent = latestTerm !== 'ALL' ? `Latest (${latestTerm})` : 'Latest Term';
        select.appendChild(autoOpt);

        const allOpt = document.createElement('option');
        allOpt.value = 'ALL';
        allOpt.textContent = `All Terms (${allItems.length})`;
        select.appendChild(allOpt);

        uniqueTerms.forEach(term => {
            const count = allItems.filter(i => i.termTag === term).length;
            const opt = document.createElement('option');
            opt.value = term;
            opt.textContent = `${term} (${count})`;
            select.appendChild(opt);
        });

        const validValues = new Set(['LATEST', 'ALL', ...uniqueTerms]);
        select.value = validValues.has(savedChoice) ? savedChoice : 'LATEST';

        return select.value === 'LATEST' ? latestTerm : select.value;
    }

    // 5. Modal UI ("Himua ni dawg")
    function openUnfinishedModal() {
        const existing = document.getElementById('bb-unfinished-overlay');
        if (existing) {
            existing.remove();
            return;
        }

        const overlay = document.createElement('div');
        overlay.id = 'bb-unfinished-overlay';
        Object.assign(overlay.style, {
            position: 'fixed',
            inset: '0',
            backgroundColor: 'rgba(0,0,0,0.55)',
            zIndex: '100000',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            fontFamily: 'system-ui, -apple-system, sans-serif'
        });

        const panel = document.createElement('div');
        Object.assign(panel.style, {
            backgroundColor: '#ffffff',
            color: '#222222',
            border: '1px solid #d1d5db',
            width: '92%',
            maxWidth: '840px',
            maxHeight: '85vh',
            borderRadius: '10px',
            boxShadow: '0 14px 36px rgba(0,0,0,0.35)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
        });

        panel.innerHTML = `
            <div style="padding: 16px 20px; background: #800000; color: #fff; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
                <h2 id="bb-modal-title">Himua ni dawg</h2>
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <select id="bb-term-select" title="Filter by Semester / Term">
                        <option value="LATEST">Loading terms...</option>
                    </select>
                    <button id="bb-refresh-btn" style="background: rgba(255,255,255,0.2); border: none; color: #fff; padding: 6px 12px; border-radius: 5px; font-size: 12px; font-weight: 600; cursor: pointer;">Refresh</button>
                    <button id="bb-close-btn" style="background: transparent; border: none; color: #fff; font-size: 22px; cursor: pointer; line-height: 1;">&times;</button>
                </div>
            </div>
            <div id="bb-unfinished-body" style="padding: 20px; overflow-y: auto; flex: 1;">
                <p style="color: #555;">Scanning your active courses for unsubmitted work...</p>
            </div>
        `;

        overlay.appendChild(panel);
        document.body.appendChild(overlay);

        const termSelect = document.getElementById('bb-term-select');
        termSelect.onchange = () => {
            localStorage.setItem(STORAGE_KEY_TERM_FILTER, termSelect.value);
            renderList(false);
        };

        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) overlay.remove();
        });
        document.getElementById('bb-close-btn').onclick = () => overlay.remove();
        document.getElementById('bb-refresh-btn').onclick = () => renderList(true);

        renderList(false);
    }

    async function renderList(forceRefresh) {
        const body = document.getElementById('bb-unfinished-body');
        if (!body) return;
        body.innerHTML = `<p style="color: #555;">Scanning your active courses for unsubmitted work...</p>`;

        try {
            const allItems = await fetchUnfinishedActivities(forceRefresh);
            const activeTermFilter = populateTermDropdown(allItems);

            const ignoredItems = getStoredSet(STORAGE_KEY_ITEMS);
            const ignoredCourses = getStoredSet(STORAGE_KEY_COURSES);

            const visibleItems = allItems.filter(item => {
                if (ignoredItems.has(item.itemKey)) return false;
                if (ignoredCourses.has(item.courseId)) return false;
                if (activeTermFilter !== 'ALL' && item.termTag !== activeTermFilter) return false;
                return true;
            });

            const ignoredCount = ignoredItems.size + ignoredCourses.size;
            const filterSummaryBar = `
                <div style="margin-bottom: 14px; font-size: 13px; color: #4b5563; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                    <span>Showing <strong>${visibleItems.length}</strong> unsubmitted item(s)${activeTermFilter !== 'ALL' ? ` in <strong>${activeTermFilter}</strong>` : ''}:</span>
                    ${ignoredCount > 0 ? `<button id="bb-reset-ignored-btn" style="background: #f3f4f6; border: 1px solid #d1d5db; color: #1f2937; padding: 4px 10px; border-radius: 5px; font-size: 12px; cursor: pointer;">Restore ${ignoredCount} Ignored</button>` : ''}
                </div>
            `;

            if (!visibleItems.length) {
                body.innerHTML = filterSummaryBar + `<p style="color: #2e7d32; font-weight: 600;">All caught up! No unsubmitted activities left to show.</p>`;
                const resetBtn = document.getElementById('bb-reset-ignored-btn');
                if (resetBtn) {
                    resetBtn.onclick = () => {
                        localStorage.removeItem(STORAGE_KEY_ITEMS);
                        localStorage.removeItem(STORAGE_KEY_COURSES);
                        renderList(false);
                    };
                }
                return;
            }

            const now = new Date();
            const rows = visibleItems.map(item => {
                const isOverdue = item.due && item.due < now;
                const dueText = item.due
                    ? item.due.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
                    : 'No due date';
                const badgeColor = isOverdue ? '#d32f2f' : (item.due ? '#ed6c02' : '#6b7280');

                return `
                    <div style="background: #ffffff; border: 1px solid #e5e7eb; border-left: 4px solid ${badgeColor}; border-radius: 6px; padding: 12px 14px; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
                        <div style="flex: 1; min-width: 220px;">
                            <div style="font-size: 12px; color: #6b7280; font-weight: 600;">${item.courseName}</div>
                            <div style="font-size: 15px; font-weight: 600; margin: 3px 0; color: #111827;">${item.title}</div>
                            <div style="font-size: 12px; color: ${badgeColor}; font-weight: 500;">
                                ${isOverdue ? 'Overdue: ' : 'Due: '}${dueText} &bull; ${item.points} pts
                            </div>
                        </div>
                        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                            <button class="bb-action-btn bb-ignore-item-btn" data-item-key="${item.itemKey}" title="Hide this activity">
                                Ignore
                            </button>
                            <button class="bb-action-btn bb-ignore-course-btn" data-course-id="${item.courseId}" title="Hide all activities from this course">
                                Ignore Course
                            </button>
                            <a href="${BASE_URL}/ultra/courses/${item.courseId}/outline"
                               style="background: #800000; color: #ffffff !important; text-decoration: none; padding: 6px 11px; border-radius: 5px; font-size: 12px; font-weight: 600; white-space: nowrap;">
                               Open Course
                            </a>
                        </div>
                    </div>
                `;
            }).join('');

            body.innerHTML = filterSummaryBar + rows;

            body.querySelectorAll('.bb-ignore-item-btn').forEach(btn => {
                btn.onclick = () => {
                    const set = getStoredSet(STORAGE_KEY_ITEMS);
                    set.add(btn.dataset.itemKey);
                    saveStoredSet(STORAGE_KEY_ITEMS, set);
                    renderList(false);
                };
            });

            body.querySelectorAll('.bb-ignore-course-btn').forEach(btn => {
                btn.onclick = () => {
                    const set = getStoredSet(STORAGE_KEY_COURSES);
                    set.add(btn.dataset.courseId);
                    saveStoredSet(STORAGE_KEY_COURSES, set);
                    renderList(false);
                };
            });

            const resetBtn = document.getElementById('bb-reset-ignored-btn');
            if (resetBtn) {
                resetBtn.onclick = () => {
                    localStorage.removeItem(STORAGE_KEY_ITEMS);
                    localStorage.removeItem(STORAGE_KEY_COURSES);
                    renderList(false);
                };
            }
        } catch (err) {
            body.innerHTML = `<p style="color: #c62828;">Error loading activities: ${err.message}</p>`;
        }
    }

    // 6. Inject Sidebar / Floating Trigger ("To Do")
    function injectTrigger() {
        if (!document.getElementById('bb-unfinished-sidebar-item')) {
            const toolsLink = Array.from(document.querySelectorAll('nav a, aside a, ul li a')).find(
                el => el.textContent && el.textContent.trim() === 'Tools'
            );
            if (toolsLink && toolsLink.closest('ul')) {
                const li = document.createElement('li');
                li.id = 'bb-unfinished-sidebar-item';
                li.innerHTML = `<a href="javascript:void(0)"><span>&#9745;</span><span>To Do</span></a>`;
                li.addEventListener('click', openUnfinishedModal);
                toolsLink.closest('ul').appendChild(li);
            }
        }

        const sidebarBtn = document.getElementById('bb-unfinished-sidebar-item');
        const floatBtn = document.getElementById('bb-unfinished-float');

        if (sidebarBtn && floatBtn) {
            floatBtn.remove();
        } else if (!sidebarBtn && !floatBtn) {
            const btn = document.createElement('button');
            btn.id = 'bb-unfinished-float';
            btn.textContent = 'To Do';
            btn.addEventListener('click', openUnfinishedModal);
            document.body.appendChild(btn);
        }
    }

    const observer = new MutationObserver(injectTrigger);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    setInterval(injectTrigger, 2000);
    injectTrigger();
})();
