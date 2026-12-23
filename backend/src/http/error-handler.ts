import type { ErrorRequestHandler } from 'express'
import { HttpError } from '../config.js'

export const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof HttpError) {
    response.status(error.statusCode).json({ error: error.message })
    return
  }

  console.error('Unhandled API error:', error)
  response.status(500).json({
    error: 'An unexpected server error occurred. Please try again.',
  })
}
