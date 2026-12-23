-- A null actor means the system. Existing rows, the foreign key (ON DELETE RESTRICT), and the index stay as they are.
ALTER TABLE `it_ticket_events` MODIFY `actorUserId` INTEGER NULL;
