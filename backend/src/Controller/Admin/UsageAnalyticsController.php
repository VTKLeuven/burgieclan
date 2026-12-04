<?php

namespace App\Controller\Admin;

use App\Entity\User;
use App\Service\Analytics\UsageAnalyticsService;
use EasyCorp\Bundle\EasyAdminBundle\Attribute\AdminRoute;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/**
 * Combined usage analytics dashboard for admins: shows new Burgieclan adoption
 * alongside Old Burgieclan (`burgieclan-backup.vtk.be`) sidebar clicks and synced
 * direct backup visits, broken down by study year, r-number cohort, and programme.
 */
#[IsGranted(User::ROLE_ADMIN)]
final class UsageAnalyticsController extends AbstractController
{
    public function __construct(
        private readonly UsageAnalyticsService $analytics,
    ) {}

    #[AdminRoute('/usage-analytics', name: 'usage_analytics')]
    public function index(Request $request): Response
    {
        $window = (string) $request->query->get('window', '30d');
        $data = $this->analytics->getDashboardData($window);

        return $this->render(
            'admin/usage_analytics.html.twig',
            [
                'stats' => $data,
            ]
        );
    }
}
