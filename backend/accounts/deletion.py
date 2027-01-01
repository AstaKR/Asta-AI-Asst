"""Deleting an account for good, at its owner's request."""

from django.db import transaction

from business.models import Business, BusinessMember
from calls.models import CallRoom


class CannotDelete(Exception):
    pass


@transaction.atomic
def delete_account(user) -> None:
    """Removes the user with their calls, meetings, audio files, contacts and settings. Payment records stay, without a name.

    A call belongs to both people on it: the other person keeps their own record of it.
    """
    if user.is_staff or user.is_superuser:
        raise CannotDelete("An administrator account cannot be deleted here. Ask another administrator to remove the admin role first.")
    membership = BusinessMember.objects.select_related("business__service_user").filter(user=user).first()
    business = membership.business if membership and membership.role == BusinessMember.Role.OWNER else None
    # An active plan gets a grace_until only when its subscription was cancelled (business/razorpay.py).
    renews = business and (business.status == Business.Status.GRACE or business.status == Business.Status.ACTIVE and not business.grace_until)
    if renews and business.razorpay_subscription_id:
        raise CannotDelete("Your business has a paid subscription. Contact us to cancel it first, so you are not charged again.")

    files = [(f.storage, f.name) for m in user.meetings.all() for f in (m.audio, m.audio_playback) if f]

    for room in CallRoom.objects.filter(created_by=user):
        other = room.participants.exclude(user=user).first()
        if other:
            room.created_by = other.user
            room.save(update_fields=["created_by"])
    if business:
        service_user = business.service_user
        business.delete()  # its tablets stop working at once
        service_user.delete()
    user.delete()

    def remove_files():
        for storage, name in files:
            storage.delete(name)

    transaction.on_commit(remove_files)
