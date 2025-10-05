'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';

interface Ticket {
  id: number;
  title: string;
  status: string;
  priority: string;
  created_by_name: string;
  assigned_agent_name: string;
  created_at: string;
  sla_breached: boolean;
  comment_count: number;
}

export default function TicketsPage() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => {
    fetchTickets();
  }, [offset]);

  const fetchTickets = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`/api/tickets?limit=10&offset=${offset}`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      
      if (response.ok) {
        const data = await response.json();
        setTickets(data.items);
        setHasMore(data.next_offset !== null);
      }
    } catch (error) {
      console.error('Failed to fetch tickets:', error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) return <div>Loading tickets...</div>;

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-3xl font-bold">Tickets</h1>
        <Link href="/tickets/new" className="bg-blue-500 text-white px-4 py-2 rounded hover:bg-blue-600">
          New Ticket
        </Link>
      </div>

      <div className="bg-white shadow-md rounded-lg overflow-hidden">
        <table className="min-w-full">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Title
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Status
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Priority
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Created By
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                Comments
              </th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {tickets.map((ticket) => (
              <tr key={ticket.id} className="hover:bg-gray-50">
                <td className="px-6 py-4 whitespace-nowrap">
                  <Link href={`/tickets/${ticket.id}`} className="text-blue-600 hover:text-blue-900">
                    {ticket.title}
                  </Link>
                  {ticket.sla_breached && (
                    <span className="ml-2 inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800">
                      SLA Breached
                    </span>
                  )}
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium
                    ${ticket.status === 'open' ? 'bg-green-100 text-green-800' : ''}
                    ${ticket.status === 'in_progress' ? 'bg-yellow-100 text-yellow-800' : ''}
                    ${ticket.status === 'resolved' ? 'bg-blue-100 text-blue-800' : ''}
                  `}>
                    {ticket.status}
                  </span>
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium
                    ${ticket.priority === 'low' ? 'bg-gray-100 text-gray-800' : ''}
                    ${ticket.priority === 'medium' ? 'bg-blue-100 text-blue-800' : ''}
                    ${ticket.priority === 'high' ? 'bg-orange-100 text-orange-800' : ''}
                    ${ticket.priority === 'urgent' ? 'bg-red-100 text-red-800' : ''}
                  `}>
                    {ticket.priority}
                  </span>
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                  {ticket.created_by_name}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                  {ticket.comment_count}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex justify-between">
        <button
          onClick={() => setOffset(Math.max(0, offset - 10))}
          disabled={offset === 0}
          className="bg-gray-300 px-4 py-2 rounded disabled:opacity-50"
        >
          Previous
        </button>
        <button
          onClick={() => setOffset(offset + 10)}
          disabled={!hasMore}
          className="bg-gray-300 px-4 py-2 rounded disabled:opacity-50"
        >
          Next
        </button>
      </div>
    </div>
  );
}