# HelpDesk Mini

A comprehensive ticketing system with SLA management, role-based access control, and threaded comments.

## API Summary

### Authentication
- `POST /api/auth/register` - Register new user
- `POST /api/auth/login` - Login user

### Tickets
- `POST /api/tickets` - Create new ticket
- `GET /api/tickets` - List tickets (with pagination and filtering)
- `GET /api/tickets/:id` - Get ticket details
- `PATCH /api/tickets/:id` - Update ticket (optimistic locking)
- `POST /api/tickets/:id/comments` - Add comment to ticket

### Features
- **Pagination**: Use `?limit=&offset=` parameters
- **Idempotency**: Include `Idempotency-Key` header in POST requests
- **Rate Limiting**: 60 requests per minute per user
- **Role-based Access Control**: user, agent, admin roles
- **SLA Management**: Automatic breach detection
- **Optimistic Locking**: Prevents update conflicts

## Example Requests

### Create Ticket
```bash
curl -X POST http://localhost:3000/api/tickets \
  -H "Authorization: Bearer <token>" \
  -H "Idempotency-Key: unique-key-123" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Website issue",
    "description": "Homepage not loading",
    "priority": "high"
  }'