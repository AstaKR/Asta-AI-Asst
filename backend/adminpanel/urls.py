from django.urls import path

from . import monitoring, views

urlpatterns = [
    path("admin/monitoring/", monitoring.MonitoringView.as_view()),
    path("monitoring/crash/", monitoring.ClientCrashView.as_view()),
    path("admin/overview/", views.OverviewView.as_view(), name="admin-overview"),
    path("admin/users/", views.UsersView.as_view(), name="admin-users"),
    path("admin/users/<int:pk>/", views.UserDetailView.as_view(), name="admin-user"),
    path("admin/payments/", views.PaymentsView.as_view(), name="admin-payments"),
    path("admin/plans/", views.PlansView.as_view(), name="admin-plans"),
    path("admin/plans/<slug:code>/", views.PlanDetailView.as_view(), name="admin-plan"),
]
