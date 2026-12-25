import React, { useCallback, useEffect, useMemo, useState } from "react";
import { openMeetingRoom } from "./webrtc-meetings.js";

const STAFF_ROLES = new Set(["admin", "head_teacher", "teacher"]);

function roleLabel(role) {
  const labels = {
    admin: "School Admin",
    head_teacher: "Head Teacher",
    teacher: "Teacher",
    student: "Student",
    parent: "Parent",
  };
  return labels[role] || "Member";
}

function classLabel(row) {
  return row?.name || row?.class_name || row?.title || "Class";
}

export function LearnClassroomHub({
  db,
  apiCall,
  schoolId,
  schoolName = "SchoolFlow",
  userId,
  userName = "",
  role = "student",
  classes = [],
  studentClassId = "",
  parentLinkedClassIds = [],
  teacherAssignedClassIds = [],
  parentAccessEnabled = false,
  onNotify,
  onBack,
}) {
  const isStaff = STAFF_ROLES.has(role);
  const isLeadership = role === "admin" || role === "head_teacher";
  const canUseParentLearn = role !== "parent" || parentAccessEnabled === true;

  const allowedClasses = useMemo(() => {
    const rows = Array.isArray(classes) ? classes : [];
    let ids = null;
    if (role === "student") ids = studentClassId ? [studentClassId] : [];
    else if (role === "parent") ids = Array.isArray(parentLinkedClassIds) ? parentLinkedClassIds : [];
    else if (role === "teacher") ids = Array.isArray(teacherAssignedClassIds) ? teacherAssignedClassIds : [];
    if (ids === null) return rows;
    const set = new Set(ids);
    return rows.filter((row) => set.has(row.id));
  }, [classes, role, studentClassId, parentLinkedClassIds, teacherAssignedClassIds]);

  const [classId, setClassId] = useState(
    studentClassId ||
      (Array.isArray(parentLinkedClassIds) ? parentLinkedClassIds[0] : "") ||
      (Array.isArray(teacherAssignedClassIds) ? teacherAssignedClassIds[0] : "") ||
      classes?.[0]?.id ||
      ""
  );
  const [tab, setTab] = useState("discussions");
  const [posts, setPosts] = useState([]);
  const [selectedPostId, setSelectedPostId] = useState("");
  const [replies, setReplies] = useState([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [postsError, setPostsError] = useState("");
  const [postTitle, setPostTitle] = useState("");
  const [postBody, setPostBody] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const [meetings, setMeetings] = useState([]);
  const [meetingsLoading, setMeetingsLoading] = useState(false);
  const [meetingsError, setMeetingsError] = useState("");
  const [meetingTitle, setMeetingTitle] = useState("Class lesson");
  const [meetingAudience, setMeetingAudience] = useState("class_students");
  const [meetingCallMode, setMeetingCallMode] = useState("video");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!allowedClasses.some((row) => row.id === classId) && allowedClasses[0]?.id) {
      setClassId(allowedClasses[0].id);
    }
  }, [allowedClasses, classId]);

  const selectedClass = useMemo(
    () => allowedClasses.find((row) => row.id === classId) || null,
    [allowedClasses, classId]
  );

  const loadPosts = useCallback(async () => {
    if (!db || !schoolId || !classId || !canUseParentLearn) {
      setPosts([]);
      setSelectedPostId("");
      return;
    }
    setPostsLoading(true);
    setPostsError("");
    try {
      const { data, error } = await db
        .from("learn_discussion_posts")
        .select("id,school_id,class_id,author_user_id,author_role,title,body,status,created_at,updated_at")
        .eq("school_id", schoolId)
        .eq("class_id", classId)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      const rows = Array.isArray(data) ? data : [];
      setPosts(rows);
      setSelectedPostId((current) => {
        if (current && rows.some((row) => row.id === current)) return current;
        return rows[0]?.id || "";
      });
    } catch (error) {
      setPostsError(error?.message || "Could not load this class discussion.");
      setPosts([]);
    } finally {
      setPostsLoading(false);
    }
  }, [db, schoolId, classId, canUseParentLearn]);

  useEffect(() => {
    loadPosts();
    if (!db || !schoolId || !classId || !canUseParentLearn) return undefined;
    const channel = db
      .channel("sf-learn-discussions-" + schoolId + "-" + classId)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "learn_discussion_posts", filter: "class_id=eq." + classId },
        () => loadPosts()
      )
      .subscribe();
    return () => {
      db.removeChannel(channel);
    };
  }, [db, schoolId, classId, canUseParentLearn, loadPosts]);

  const loadReplies = useCallback(async (postId) => {
    if (!db || !postId || !schoolId || !classId || !canUseParentLearn) {
      setReplies([]);
      return;
    }
    try {
      const { data, error } = await db
        .from("learn_discussion_replies")
        .select("id,post_id,author_user_id,author_role,body,created_at")
        .eq("school_id", schoolId)
        .eq("class_id", classId)
        .eq("post_id", postId)
        .order("created_at", { ascending: true })
        .limit(100);
      if (error) throw error;
      setReplies(Array.isArray(data) ? data : []);
    } catch (error) {
      setPostsError(error?.message || "Could not load discussion replies.");
      setReplies([]);
    }
  }, [db, schoolId, classId, canUseParentLearn]);

  useEffect(() => {
    if (selectedPostId) loadReplies(selectedPostId);
    else setReplies([]);
  }, [selectedPostId, loadReplies]);

  useEffect(() => {
    if (!db || !selectedPostId || !schoolId || !classId || !canUseParentLearn) return undefined;
    const channel = db
      .channel("sf-learn-replies-" + selectedPostId)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "learn_discussion_replies", filter: "post_id=eq." + selectedPostId },
        () => loadReplies(selectedPostId)
      )
      .subscribe();
    return () => {
      db.removeChannel(channel);
    };
  }, [db, selectedPostId, schoolId, classId, canUseParentLearn, loadReplies]);

  const loadMeetings = useCallback(async () => {
    if (!canUseParentLearn || typeof apiCall !== "function") return;
    setMeetingsLoading(true);
    setMeetingsError("");
    try {
      const payload = await apiCall("GET", "/api/meetings");
      setMeetings(Array.isArray(payload?.meetings) ? payload.meetings : []);
    } catch (error) {
      setMeetingsError(error?.message || "Could not load class sessions.");
      setMeetings([]);
    } finally {
      setMeetingsLoading(false);
    }
  }, [apiCall, canUseParentLearn]);

  useEffect(() => {
    loadMeetings();
  }, [loadMeetings]);

  const visibleMeetings = useMemo(() => {
    return meetings
      .filter((meeting) => meeting.class_id === classId)
      .filter((meeting) => {
        if (role === "student") return meeting.audience_type === "class_students";
        if (role === "parent") return meeting.audience_type === "class_parents";
        return ["class_students", "class_parents"].includes(meeting.audience_type);
      })
      .sort((a, b) => {
        const rank = { live: 0, scheduled: 1, ended: 2, cancelled: 3 };
        const diff = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
        if (diff) return diff;
        return new Date(a.scheduled_for || a.created_at || 0) - new Date(b.scheduled_for || b.created_at || 0);
      });
  }, [meetings, classId, role]);

  const notify = (message, type = "info") => {
    if (typeof onNotify === "function") onNotify(message, type);
  };

  const createPost = async (event) => {
    event.preventDefault();
    const title = postTitle.trim();
    const body = postBody.trim();
    if (title.length < 3 || body.length < 3 || !db || !selectedClass || !userId) return;
    setBusy(true);
    try {
      const { error } = await db.from("learn_discussion_posts").insert({
        school_id: schoolId,
        class_id: classId,
        author_user_id: userId,
        title,
        body,
      });
      if (error) throw error;
      setPostTitle("");
      setPostBody("");
      await loadPosts();
      notify("Your class discussion was posted.", "success");
    } catch (error) {
      notify(error?.message || "Could not post your discussion.", "error");
    } finally {
      setBusy(false);
    }
  };

  const createReply = async (event) => {
    event.preventDefault();
    const body = replyBody.trim();
    const post = posts.find((row) => row.id === selectedPostId);
    if (body.length < 1 || !post || !db || !userId) return;
    setBusy(true);
    try {
      const { error } = await db.from("learn_discussion_replies").insert({
        school_id: schoolId,
        class_id: classId,
        post_id: post.id,
        author_user_id: userId,
        body,
      });
      if (error) throw error;
      setReplyBody("");
      await loadReplies(post.id);
    } catch (error) {
      notify(error?.message || "Could not send your reply.", "error");
    } finally {
      setBusy(false);
    }
  };

  const hidePost = async (post) => {
    if (!db || !post?.id || !isStaff) return;
    setBusy(true);
    try {
      const { error } = await db
        .from("learn_discussion_posts")
        .update({ status: "hidden" })
        .eq("id", post.id)
        .eq("school_id", schoolId);
      if (error) throw error;
      await loadPosts();
      notify("Discussion hidden from the class.", "success");
    } catch (error) {
      notify(error?.message || "Could not moderate this discussion.", "error");
    } finally {
      setBusy(false);
    }
  };

  const joinMeeting = async (meeting, host = false) => {
    if (!db || !meeting?.id) return;
    try {
      await openMeetingRoom({
        db,
        meeting,
        participant: {
          userId: userId || "",
          name: userName || roleLabel(role),
          role,
        },
        isHost: host || isLeadership || meeting.host_user_id === userId,
        schoolName,
        onLeave: () => loadMeetings().catch(() => {}),
      });
    } catch (error) {
      notify(error?.message || "Could not open the classroom.", "error");
    }
  };

  const createClassSession = async (event) => {
    event.preventDefault();
    if (!isStaff || !classId || !meetingTitle.trim()) return;
    setBusy(true);
    try {
      const payload = await apiCall("POST", "/api/meetings", {
        action: "create",
        title: meetingTitle.trim(),
        audienceType: meetingAudience,
        classId,
        callMode: meetingCallMode,
        startNow: true,
      });
      const meeting = payload?.meeting;
      if (!meeting?.id) throw new Error("The class session could not be created.");
      setMeetings((current) => [meeting, ...current.filter((row) => row.id !== meeting.id)]);
      setTab("sessions");
      await joinMeeting(meeting, true);
      notify("Class session started.", "success");
    } catch (error) {
      notify(error?.message || "Could not start the class session.", "error");
    } finally {
      setBusy(false);
    }
  };

  const startMeeting = async (meeting) => {
    if (!isStaff || !meeting?.id) return;
    setBusy(true);
    try {
      const payload = await apiCall("POST", "/api/meetings", { action: "start", id: meeting.id });
      const updated = payload?.meeting || { ...meeting, status: "live" };
      setMeetings((current) => current.map((row) => row.id === updated.id ? updated : row));
      await joinMeeting(updated, true);
    } catch (error) {
      notify(error?.message || "Could not start this class session.", "error");
    } finally {
      setBusy(false);
    }
  };

  if (role === "parent" && !canUseParentLearn) {
    return (
      <section className="sf-learn-empty-card">
        <button type="button" className="sf-learn-btn-ghost" onClick={onBack}>← Back to Learn</button>
        <h2>Classroom</h2>
        <p>Your school has not enabled Parent access to SchoolFlow Learn.</p>
      </section>
    );
  }

  if (!allowedClasses.length) {
    return (
      <section className="sf-learn-empty-card">
        <button type="button" className="sf-learn-btn-ghost" onClick={onBack}>← Back to Learn</button>
        <h2>Classroom</h2>
        <p>No class is currently linked to this account in the selected school.</p>
      </section>
    );
  }

  return (
    <section className="sf-learn-classroom" style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <div>
          <button type="button" className="sf-learn-btn-ghost" onClick={onBack}>← Back to Learn</button>
          <h2 style={{ margin: "8px 0 0" }}>Classroom</h2>
          <p className="muted" style={{ margin: "4px 0 0" }}>Class discussions, live lessons, classroom chat and whiteboard.</p>
        </div>
        <label style={{ display: "grid", gap: 5, minWidth: 190 }}>
          <span className="muted">Class</span>
          <select value={classId} onChange={(event) => setClassId(event.target.value)} disabled={allowedClasses.length <= 1}>
            {allowedClasses.map((row) => <option key={row.id} value={row.id}>{classLabel(row)}</option>)}
          </select>
        </label>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className={tab === "discussions" ? "sf-learn-btn-primary" : "sf-learn-btn-secondary"} onClick={() => setTab("discussions")}>Class Discussions</button>
        <button type="button" className={tab === "sessions" ? "sf-learn-btn-primary" : "sf-learn-btn-secondary"} onClick={() => setTab("sessions")}>Live Sessions</button>
      </div>

      {tab === "discussions" ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))", gap: 14 }}>
          <div style={{ display: "grid", alignContent: "start", gap: 12 }}>
            <form onSubmit={createPost} className="sf-learn-card" style={{ display: "grid", gap: 9, padding: 14 }}>
              <strong>Start a discussion</strong>
              <input value={postTitle} onChange={(event) => setPostTitle(event.target.value)} placeholder="Discussion title" maxLength={140} required />
              <textarea value={postBody} onChange={(event) => setPostBody(event.target.value)} placeholder="Ask a question or share a learning idea…" rows={4} maxLength={3000} required />
              <button type="submit" className="sf-learn-btn-primary" disabled={busy || !userId || !postTitle.trim() || !postBody.trim()}>Post to class</button>
            </form>
            <div className="sf-learn-card" style={{ display: "grid", gap: 8, padding: 14 }}>
              <strong>Recent discussions</strong>
              {postsLoading ? <p className="muted">Loading discussions…</p> : null}
              {postsError ? <p role="alert" className="muted">{postsError}</p> : null}
              {!postsLoading && !posts.length ? <p className="muted">No discussions yet. Start the first one.</p> : null}
              {posts.map((post) => (
                <button
                  key={post.id}
                  type="button"
                  className="sf-learn-btn-ghost"
                  onClick={() => setSelectedPostId(post.id)}
                  aria-pressed={selectedPostId === post.id}
                  style={{ textAlign: "left", whiteSpace: "normal", border: selectedPostId === post.id ? "1px solid var(--sf-primary, #1d4ed8)" : "1px solid var(--sf-border, #e2e8f0)", borderRadius: 10, padding: 10 }}
                >
                  <strong>{post.title}</strong>
                  <small className="muted" style={{ display: "block" }}>{roleLabel(post.author_role)} · {new Date(post.created_at).toLocaleString()}</small>
                  {post.status === "hidden" ? <small>Hidden from class</small> : null}
                </button>
              ))}
            </div>
          </div>

          <div className="sf-learn-card" style={{ display: "grid", alignContent: "start", gap: 12, padding: 14 }}>
            {posts.find((post) => post.id === selectedPostId) ? (
              <>
                {(() => {
                  const post = posts.find((row) => row.id === selectedPostId);
                  return (
                    <>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                        <div>
                          <h3 style={{ margin: 0 }}>{post.title}</h3>
                          <small className="muted">{post.author_user_id === userId ? "You" : roleLabel(post.author_role)} · {new Date(post.created_at).toLocaleString()}</small>
                        </div>
                        {isStaff && post.status !== "hidden" ? <button type="button" className="sf-learn-btn-ghost" onClick={() => hidePost(post)} disabled={busy}>Hide</button> : null}
                      </div>
                      <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{post.body}</p>
                      <div style={{ borderTop: "1px solid var(--sf-border, #e2e8f0)", paddingTop: 12, display: "grid", gap: 10 }}>
                        <strong>Replies ({replies.length})</strong>
                        {replies.map((reply) => (
                          <div key={reply.id} style={{ borderBottom: "1px solid var(--sf-border, #e2e8f0)", paddingBottom: 8 }}>
                            <small className="muted">{reply.author_user_id === userId ? "You" : roleLabel(reply.author_role)} · {new Date(reply.created_at).toLocaleString()}</small>
                            <p style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>{reply.body}</p>
                          </div>
                        ))}
                        <form onSubmit={createReply} style={{ display: "grid", gap: 8 }}>
                          <textarea value={replyBody} onChange={(event) => setReplyBody(event.target.value)} placeholder="Write a reply…" rows={3} maxLength={2000} required />
                          <button type="submit" className="sf-learn-btn-secondary" disabled={busy || !replyBody.trim()}>Send reply</button>
                        </form>
                      </div>
                    </>
                  );
                })()}
              </>
            ) : (
              <p className="muted">Choose a discussion to read the conversation and reply.</p>
            )}
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          {isStaff ? (
            <form onSubmit={createClassSession} className="sf-learn-card" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end", padding: 14 }}>
              <label style={{ display: "grid", gap: 5, flex: "1 1 190px" }}>
                <span className="muted">Session title</span>
                <input value={meetingTitle} onChange={(event) => setMeetingTitle(event.target.value)} maxLength={160} required />
              </label>
              <label style={{ display: "grid", gap: 5, minWidth: 180 }}>
                <span className="muted">Invite</span>
                <select value={meetingAudience} onChange={(event) => setMeetingAudience(event.target.value)}>
                  <option value="class_students">Students in this class</option>
                  <option value="class_parents">Parents of this class</option>
                </select>
              </label>
              <label style={{ display: "grid", gap: 5, width: 135 }}>
                <span className="muted">Call mode</span>
                <select value={meetingCallMode} onChange={(event) => setMeetingCallMode(event.target.value)}>
                  <option value="video">Video</option>
                  <option value="audio">Audio only</option>
                </select>
              </label>
              <button type="submit" className="sf-learn-btn-primary" disabled={busy || !meetingTitle.trim()}>Start class now</button>
            </form>
          ) : null}
          <div className="sf-learn-card" style={{ display: "grid", gap: 10, padding: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
              <strong>Class sessions</strong>
              <button type="button" className="sf-learn-btn-ghost" onClick={() => loadMeetings()} disabled={meetingsLoading}>Refresh</button>
            </div>
            {meetingsLoading ? <p className="muted">Loading class sessions…</p> : null}
            {meetingsError ? <p role="alert" className="muted">{meetingsError}</p> : null}
            {!meetingsLoading && !visibleMeetings.length ? <p className="muted">No class sessions are available for this class yet.</p> : null}
            {visibleMeetings.map((meeting) => (
              <div key={meeting.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center", borderTop: "1px solid var(--sf-border, #e2e8f0)", paddingTop: 10 }}>
                <div>
                  <strong>{meeting.title}</strong>
                  <small className="muted" style={{ display: "block" }}>
                    {meeting.audience_type === "class_students" ? "Students" : "Parents"} · {meeting.call_mode === "audio" ? "Audio only" : "Video"} · {meeting.status}
                    {meeting.status === "scheduled" && meeting.scheduled_for ? " · " + new Date(meeting.scheduled_for).toLocaleString() : ""}
                  </small>
                </div>
                {meeting.status === "live" ? (
                  <button type="button" className="sf-learn-btn-primary" onClick={() => joinMeeting(meeting)} disabled={busy}>Join live class</button>
                ) : null}
                {isStaff && meeting.status === "scheduled" && (isLeadership || meeting.host_user_id === userId) ? (
                  <button type="button" className="sf-learn-btn-secondary" onClick={() => startMeeting(meeting)} disabled={busy}>Start and join</button>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
