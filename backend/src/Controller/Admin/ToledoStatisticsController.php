<?php

namespace App\Controller\Admin;

use App\Entity\User;
use App\Service\Toledo\ToledoStatistics;
use EasyCorp\Bundle\EasyAdminBundle\Attribute\AdminRoute;
use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Security\Http\Attribute\IsGranted;

/** How much students share and open on the Toledo tab. */
#[IsGranted(User::ROLE_ADMIN)]
final class ToledoStatisticsController extends AbstractController
{
    #[AdminRoute('/toledo-statistics', name: 'toledo_statistics')]
    public function index(Request $request, ToledoStatistics $statistics): Response
    {
        return $this->render(
            'admin/toledo_statistics.html.twig',
            ['stats' => $statistics->collect((string) $request->query->get('window', '30d'))]
        );
    }
}
