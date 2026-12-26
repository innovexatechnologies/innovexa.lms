import { useState, type ReactNode } from 'react'
import { ArrowUpRight, Clock3, Play, Video } from 'lucide-react'
import {
  extractYouTubeVideoId,
  youtubeThumbnailUrl,
  type VideoLecture,
} from '../services/videoLecturesService'

interface VideoLectureCardProps {
  lecture: VideoLecture
  actions?: ReactNode
  previewImageUrl?: string | null
}

function formatLectureDate(value: string): string {
  const date = new Date(`${value}T00:00:00`)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date)
}

function formatDuration(minutes: number | null): string | null {
  if (minutes === null) return null
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60
  if (!hours) return `${remainder} min`
  return remainder ? `${hours} hr ${remainder} min` : `${hours} hr`
}

export function VideoLectureCard({
  lecture,
  actions,
  previewImageUrl = null,
}: VideoLectureCardProps) {
  const [failedImageUrls, setFailedImageUrls] = useState<Set<string>>(new Set())
  const imageCandidates = [
    previewImageUrl,
    lecture.thumbnail_url,
    youtubeThumbnailUrl(lecture.youtube_url),
  ].filter((value): value is string => Boolean(value))
  const thumbnailUrl = imageCandidates.find((url) => !failedImageUrls.has(url)) ?? null
  const duration = formatDuration(lecture.duration_minutes)
  const canWatch = Boolean(extractYouTubeVideoId(lecture.youtube_url))
  const thumbnailContent = thumbnailUrl ? (
    <>
      <img
        alt=""
        onError={() => {
          setFailedImageUrls((current) => {
            const next = new Set(current)
            next.add(thumbnailUrl)
            return next
          })
        }}
        src={thumbnailUrl}
      />
      <span className="video-lecture-play-icon">
        <Play aria-hidden="true" size={21} fill="currentColor" />
      </span>
    </>
  ) : (
    <div className="video-lecture-thumbnail video-lecture-thumbnail-fallback">
      <Video aria-hidden="true" size={32} />
      <span>INNOVEXA.LMS</span>
    </div>
  )

  return (
    <article className="video-lecture-card">
      {canWatch ? (
        <a
          aria-label={`Watch ${lecture.title} on YouTube`}
          className="video-lecture-thumbnail"
          href={lecture.youtube_url}
          rel="noopener noreferrer"
          target="_blank"
        >
          {thumbnailContent}
        </a>
      ) : (
        <div aria-label="Video lecture thumbnail preview" className="video-lecture-thumbnail">
          {thumbnailContent}
        </div>
      )}
      <div className="video-lecture-card-body">
        <div className="video-lecture-card-meta">
          <span>{lecture.course_title || 'Course video lecture'}</span>
          <span className={`status-pill status-${lecture.status}`}>{lecture.status}</span>
        </div>
        <h3>{lecture.title}</h3>
        {lecture.short_description && <p>{lecture.short_description}</p>}
        <div className="video-lecture-card-details">
          <span>{formatLectureDate(lecture.lecture_date)}</span>
          {duration && (
            <span><Clock3 aria-hidden="true" size={14} /> {duration}</span>
          )}
          {lecture.topic && <span>{lecture.topic}</span>}
        </div>
        {(lecture.teacher_name || lecture.teacher_unique_code) && (
          <span className="video-lecture-teacher">
            {lecture.teacher_name || 'Instructor'}
            {lecture.teacher_unique_code ? ` · ${lecture.teacher_unique_code}` : ''}
          </span>
        )}
        <div className="video-lecture-card-footer">
          {canWatch ? (
            <a
              className="dashboard-primary-button video-lecture-watch-button"
              href={lecture.youtube_url}
              rel="noopener noreferrer"
              target="_blank"
            >
              <Play aria-hidden="true" size={15} fill="currentColor" /> Watch lecture
              <ArrowUpRight aria-hidden="true" size={14} />
            </a>
          ) : (
            <button className="dashboard-primary-button video-lecture-watch-button" disabled type="button">
              <Play aria-hidden="true" size={15} fill="currentColor" /> Watch lecture
            </button>
          )}
          {actions}
        </div>
      </div>
    </article>
  )
}
