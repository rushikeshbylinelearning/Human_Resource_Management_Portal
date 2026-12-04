import { useState, useEffect, useMemo } from "react";
import api from "../../api/axios";
import BarChart2 from "lucide-react/dist/esm/icons/bar-chart-2";
import Check from "lucide-react/dist/esm/icons/check";
import {
  getPollQuestions,
  hasSubmitted,
  isPollExpired,
} from "../../utils/pollHelpers";

function formatClosesAt(closesAt) {
  if (!closesAt) return null;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(closesAt));
}

const PollMessage = ({ msg, onVoted }) => {
  const [answers, setAnswers] = useState({});
  const [voting, setVoting] = useState(false);
  const [localMsg, setLocalMsg] = useState(msg);

  useEffect(() => {
    setLocalMsg(msg);
  }, [msg]);

  const poll = localMsg.poll;
  const questions = useMemo(() => getPollQuestions(poll), [poll]);
  const submitted = hasSubmitted(localMsg);
  const closed = Boolean(poll?.isClosed || isPollExpired(poll));
  const showResults = submitted || closed;
  const totalVotes = poll?.totalVotes || 0;
  const isMulti = questions.length > 1 || (poll?.questions?.length > 0);
  const title =
    poll?.title ||
    (questions.length === 1 ? questions[0]?.text : null) ||
    localMsg.message;

  useEffect(() => {
    if (!submitted) return;
    const initial = {};
    if (localMsg.userAnswers?.length) {
      for (const a of localMsg.userAnswers) {
        if (a.text != null) {
          initial[a.questionIndex] = { text: a.text };
        } else {
          initial[a.questionIndex] = { optionIndices: a.optionIndices || [] };
        }
      }
    } else if (localMsg.userVote?.length) {
      initial[0] = { optionIndices: localMsg.userVote };
    }
    setAnswers(initial);
  }, [submitted, localMsg.userAnswers, localMsg.userVote]);

  const toggleOption = (qIdx, optIdx) => {
    if (showResults || voting) return;
    const q = questions[qIdx];
    setAnswers((prev) => {
      const current = prev[qIdx]?.optionIndices || [];
      let next;
      if (q.allowMultiple) {
        next = current.includes(optIdx)
          ? current.filter((i) => i !== optIdx)
          : [...current, optIdx];
      } else {
        next = [optIdx];
      }
      return { ...prev, [qIdx]: { optionIndices: next } };
    });
  };

  const setTextAnswer = (qIdx, text) => {
    if (showResults || voting) return;
    setAnswers((prev) => ({ ...prev, [qIdx]: { text } }));
  };

  const allAnswered = questions.every((q, idx) => {
    const a = answers[idx];
    if (!a) return false;
    if (q.type === "text") return Boolean(a.text?.trim());
    return Array.isArray(a.optionIndices) && a.optionIndices.length > 0;
  });

  const answeredCount = questions.filter((q, idx) => {
    const a = answers[idx];
    if (!a) return false;
    if (q.type === "text") return Boolean(a.text?.trim());
    return Array.isArray(a.optionIndices) && a.optionIndices.length > 0;
  }).length;

  const submitVote = async () => {
    if (!allAnswered || voting) return;
    try {
      setVoting(true);
      const payload = isMulti
        ? {
            answers: questions.map((q, idx) => {
              const a = answers[idx];
              if (q.type === "text") {
                return { questionIndex: idx, text: a.text.trim() };
              }
              return { questionIndex: idx, optionIndices: a.optionIndices };
            }),
          }
        : { optionIndices: answers[0]?.optionIndices || [] };

      const { data } = await api.post(`/announcements/${localMsg._id}/vote`, payload);
      const updated = {
        ...localMsg,
        ...(data.announcement || {}),
        userVote: data.userVote ?? data.announcement?.userVote,
        userAnswers: data.userAnswers ?? data.announcement?.userAnswers,
      };
      setLocalMsg(updated);
      onVoted?.(updated);
    } catch (error) {
      alert(error.response?.data?.message || "Failed to submit");
    } finally {
      setVoting(false);
    }
  };

  const getPct = (voteCount, questionTotal) => {
    const base = questionTotal || totalVotes;
    if (!base) return 0;
    return Math.round((voteCount / base) * 100);
  };

  const getUserSelections = (qIdx) => {
    if (localMsg.userAnswers?.length) {
      const a = localMsg.userAnswers.find((x) => x.questionIndex === qIdx);
      return a?.optionIndices || [];
    }
    if (qIdx === 0 && localMsg.userVote) return localMsg.userVote;
    return answers[qIdx]?.optionIndices || [];
  };

  const getUserText = (qIdx) => {
    if (localMsg.userAnswers?.length) {
      const a = localMsg.userAnswers.find((x) => x.questionIndex === qIdx);
      return a?.text || "";
    }
    return answers[qIdx]?.text || "";
  };

  const statusLabel = closed ? "Closed" : submitted ? "Voted" : "Open";
  const closesLabel = formatClosesAt(poll?.closesAt);

  return (
    <div className="announcement-poll-card">
      <div className="announcement-poll-top">
        <span className="announcement-poll-badge">
          <BarChart2 size={12} />
          {isMulti && questions.length > 1 ? "Survey" : "Poll"}
          {questions.length > 1 ? ` · ${questions.length} questions` : ""}
        </span>
        <span className={`announcement-poll-status status-${statusLabel.toLowerCase()}`}>
          {statusLabel}
        </span>
      </div>

      {title && <h3 className="announcement-poll-title">{title}</h3>}

      {questions.map((q, qIdx) => {
        const userSelections = getUserSelections(qIdx);
        const userText = getUserText(qIdx);
        const questionTotal = (q.options || []).reduce(
          (sum, opt) => sum + (opt.voteCount || 0),
          0
        );
        const showQuestionText = questions.length > 1 || (poll?.title && q.text && q.text !== title);

        return (
          <section key={qIdx} className="announcement-poll-question-block">
            {showQuestionText && (
              <div className="announcement-poll-q-head">
                <span className="announcement-poll-question-num">{qIdx + 1}</span>
                <div>
                  <div className="announcement-poll-question">{q.text}</div>
                  <div className="announcement-poll-hint">
                    {q.type === "text"
                      ? "Write a short answer"
                      : q.allowMultiple
                        ? "Select every option that applies"
                        : "Choose one option"}
                  </div>
                </div>
              </div>
            )}
            {!showQuestionText && q.type === "multiple_choice" && (
              <div className="announcement-poll-hint announcement-poll-hint-solo">
                {q.allowMultiple ? "Select every option that applies" : "Choose one option"}
              </div>
            )}

            {q.type === "text" ? (
              showResults ? (
                <div className="announcement-poll-text-answer">
                  <span className="announcement-poll-text-label">Your answer</span>
                  {userText || <em>No answer</em>}
                </div>
              ) : (
                <textarea
                  className="announcement-poll-textarea"
                  value={answers[qIdx]?.text || ""}
                  onChange={(e) => setTextAnswer(qIdx, e.target.value)}
                  placeholder="Type your answer"
                  maxLength={2000}
                  rows={3}
                  disabled={voting}
                />
              )
            ) : (
              <div className="announcement-poll-options" role="group" aria-label={q.text || title}>
                {q.options?.map((opt, idx) => {
                  const picked =
                    (answers[qIdx]?.optionIndices || []).includes(idx) ||
                    userSelections.includes(idx);
                  const votes = opt.voteCount || 0;
                  const pct = getPct(votes, questionTotal);
                  const letter = String.fromCharCode(65 + idx);

                  return (
                    <button
                      key={idx}
                      type="button"
                      className={`announcement-poll-option${picked ? " selected" : ""}${showResults ? " is-result" : ""}`}
                      onClick={() => toggleOption(qIdx, idx)}
                      disabled={showResults || voting}
                      aria-pressed={picked}
                    >
                      <span className={`announcement-poll-mark${q.allowMultiple ? " is-check" : ""}`} aria-hidden="true">
                        {picked && <Check size={12} strokeWidth={3} />}
                      </span>
                      <span className="announcement-poll-letter" aria-hidden="true">{letter}</span>
                      <span className="announcement-poll-option-main">
                        <span className="announcement-poll-option-text">
                          {opt.text}
                          {showResults && userSelections.includes(idx) && (
                            <span className="announcement-poll-yours">Your vote</span>
                          )}
                        </span>
                        {showResults && (
                          <span className="announcement-poll-track" aria-hidden="true">
                            <span className="announcement-poll-fill" style={{ width: `${pct}%` }} />
                          </span>
                        )}
                      </span>
                      {showResults && (
                        <span className="announcement-poll-option-stat">
                          <strong>{pct}%</strong>
                          <em>{votes}</em>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}

      {!showResults && (
        <div className="announcement-poll-actions">
          {questions.length > 1 && (
            <span className="announcement-poll-progress">
              {answeredCount} of {questions.length} answered
            </span>
          )}
          <button
            type="button"
            className="announcement-poll-submit"
            disabled={!allAnswered || voting}
            onClick={submitVote}
          >
            {voting
              ? "Submitting…"
              : isMulti && questions.length > 1
                ? "Submit survey"
                : "Submit vote"}
          </button>
        </div>
      )}

      <div className="announcement-poll-meta">
        <span>
          {totalVotes} {totalVotes === 1 ? "response" : "responses"}
        </span>
        {closesLabel && !closed && <span>Closes {closesLabel}</span>}
        {closed && <span className="announcement-poll-closed">No more responses</span>}
      </div>
    </div>
  );
};

export default PollMessage;
